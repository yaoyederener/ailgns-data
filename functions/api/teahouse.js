// 🍵 起源茶舍奖池计划 API（隐藏内测接口，前台菜单不露出）
//   GET  /api/teahouse[?a=钱包&round=YYYY-MM-DD]
//        → 返回配置、实时 AiLGNS 价、当期奖池三源构成、参与明细、注资流水、往期中奖榜；
//          到达每日北京时间 22:00 自动封榜定种子并在种子块出块后自动公平开奖！
//   POST /api/teahouse
//        action: "enter"             → 核验 Anubis 链 5 DAI 整数倍 Transfer 回执并记入当期奖券（防重放）
//        action: "admin_cfg"         → 站长配置专属奖池钱包/域名/滚存策略/公告/暂停开关
//        action: "admin_inject"      → 站长登记自有资金注入(self)或外部利润回馈(profit)
//        action: "admin_del_inject"  → 站长删除当期误填的注资记录
//        action: "admin_draw"        → 站长手动触发/完成指定期开奖（仍严格使用链上区块哈希公平算奖）
//        action: "admin_payout"      → 站长登记 AiLGNS 发放交易哈希并发送站内信通知中奖者

import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { pushInbox } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { getRefundBlockInfo } from "../../lib/flagged.js";
import {
  TEAHOUSE,
  round2,
  round4,
  currentRoundId,
  prevRoundIdOf,
  drawAtMs,
  summarizePool,
  pickWinningTicket,
  findEntryByTicket
} from "../../lib/teahouse.js";

const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const K_CFG = "tea:cfg:v1";
const K_HIST = "tea:hist:v1";
const K_ROUND = (id) => "tea:r:" + id;
const K_TX = (tx) => "tea:tx:" + tx;

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const isTx = (s) => /^0x[0-9a-f]{64}$/.test(low(s));
const padTopic = (a) => "0x" + low(a).replace(/^0x/, "").padStart(64, "0");
const padCall = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const hex = (n) => "0x" + Math.max(0, Math.floor(n)).toString(16);
const J = (o, s) => new Response(JSON.stringify(o), {
  status: s || 200,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});
const keyOk = (env, k) => !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));

async function rpc(method, params) {
  let err;
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const r = await rpcFetch(RPCS[k % RPCS.length], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
      });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || "rpc error");
      return j.result;
    } catch (e) { err = e; }
  }
  throw err;
}

async function getAilgnsPrice(kv) {
  try {
    if (kv) {
      const snap = await kv.get("kc:1m:v2", "json").catch(() => null);
      if (snap && Number(snap.cur) > 10 && Number(snap.cur) < 1e6) return round2(Number(snap.cur));
    }
  } catch (e) {}
  try {
    const [bDai, bAil] = await Promise.all([
      rpc("eth_call", [{ to: TEAHOUSE.dai, data: "0x70a08231" + padCall(TEAHOUSE.ailDaiPool) }, "latest"]),
      rpc("eth_call", [{ to: TEAHOUSE.ailgns, data: "0x70a08231" + padCall(TEAHOUSE.ailDaiPool) }, "latest"])
    ]);
    const u = Number(BigInt(bDai || "0x0")) / 1e18;
    const a = Number(BigInt(bAil || "0x0")) / 1e18;
    if (u > 0 && a > 0) return round2(u / a);
  } catch (e) {}
  return 0;
}

async function getPoolOnChainBalances(poolAddr) {
  if (!isAddr(poolAddr)) return { dai: null, ailgns: null };
  try {
    const [dHex, aHex] = await Promise.all([
      rpc("eth_call", [{ to: TEAHOUSE.dai, data: "0x70a08231" + padCall(poolAddr) }, "latest"]),
      rpc("eth_call", [{ to: TEAHOUSE.ailgns, data: "0x70a08231" + padCall(poolAddr) }, "latest"])
    ]);
    return {
      dai: round2(Number(BigInt(dHex || "0x0") / 10n ** 14n) / 1e4),
      ailgns: round4(Number(BigInt(aHex || "0x0") / 10n ** 14n) / 1e4)
    };
  } catch (e) {
    return { dai: null, ailgns: null };
  }
}

async function loadCfg(kv) {
  const saved = kv ? await kv.get(K_CFG, "json").catch(() => null) : null;
  return {
    poolAddr: isAddr(saved && saved.poolAddr) ? low(saved.poolAddr) : "",
    poolDomain: String((saved && saved.poolDomain) || "").trim().toLowerCase(),
    autoDraw: saved ? saved.autoDraw !== false : true,
    rolloverRetain: saved ? saved.rolloverRetain !== false : true, // 10% 余款默认滚存进下期底池
    paused: !!(saved && saved.paused),
    notice: String((saved && saved.notice) || "").trim().slice(0, 240),
    updatedAt: Number((saved && saved.updatedAt) || 0)
  };
}

function emptyRound(id) {
  return {
    id,
    drawAt: drawAtMs(id),
    rolloverDai: 0,
    injections: [],
    entries: [],
    status: "open",
    seedBlock: 0,
    seedHash: "",
    digest: "",
    totalTickets: 0,
    winTicket: 0,
    winner: "",
    winnerEntryId: "",
    poolTotalDai: 0,
    prizeDai: 0,
    retainDai: 0,
    ailPxAtDraw: 0,
    estAilgns: 0,
    paidAilgns: 0,
    payoutTx: "",
    drawnAt: 0,
    paidAt: 0
  };
}

async function loadRound(kv, id) {
  if (!kv || !id) return emptyRound(id);
  const r = await kv.get(K_ROUND(id), "json").catch(() => null);
  return r && r.id ? r : emptyRound(id);
}

async function upsertHistory(kv, r) {
  if (!kv || !r || !r.id) return;
  const hist = (await kv.get(K_HIST, "json").catch(() => null)) || [];
  const item = {
    id: r.id,
    drawAt: r.drawAt,
    status: r.status,
    poolTotalDai: r.poolTotalDai,
    prizeDai: r.prizeDai,
    retainDai: r.retainDai,
    ailPxAtDraw: r.ailPxAtDraw,
    estAilgns: r.estAilgns,
    paidAilgns: r.paidAilgns || 0,
    payoutTx: r.payoutTx || "",
    totalTickets: r.totalTickets || 0,
    uniquePlayers: new Set((r.entries || []).map((x) => low(x.a))).size,
    winner: r.winner || "",
    winTicket: r.winTicket || 0,
    seedBlock: r.seedBlock || 0,
    seedHash: r.seedHash || "",
    digest: r.digest || "",
    drawnAt: r.drawnAt || 0,
    paidAt: r.paidAt || 0
  };
  const next = [item].concat(hist.filter((x) => x && x.id !== r.id)).slice(0, 60);
  await kv.put(K_HIST, JSON.stringify(next));
}

// 推进到期轮次：到北京时间 22:00 封榜定未来种子块 → 种子块出块后公平算出唯一必中幸运儿
async function advanceRoundIfDue(kv, cfg, roundId, ailPx, forceNow) {
  if (!kv || !roundId) return null;
  const r = await loadRound(kv, roundId);
  const now = Date.now();
  if (r.status === "drawn" || r.status === "paid" || r.status === "rolled") return r;
  if (!forceNow && now < r.drawAt) return r;

  const sum = summarizePool(r, ailPx);
  // 若本期 0 人参与且有池内资金，100% 滚存到下一期，不浪费一分钱
  if (sum.totalTickets <= 0) {
    if (sum.totalDai <= 0) return r;
    r.status = "rolled";
    r.poolTotalDai = sum.totalDai;
    r.drawnAt = now;
    await kv.put(K_ROUND(r.id), JSON.stringify(r));
    const nextId = currentRoundId(r.drawAt + 60e3);
    if (nextId && nextId !== r.id) {
      const nr = await loadRound(kv, nextId);
      if (!nr.rolledFrom || nr.rolledFrom.indexOf(r.id) < 0) {
        nr.rolloverDai = round2((nr.rolloverDai || 0) + sum.totalDai);
        nr.rolledFrom = (nr.rolledFrom || []).concat([r.id]);
        await kv.put(K_ROUND(nr.id), JSON.stringify(nr));
      }
    }
    await upsertHistory(kv, r);
    return r;
  }

  // 第 1 步：封榜并锁定未来第 5 个区块作为不可预测的随机种子
  const blkLatest = await rpc("eth_getBlockByNumber", ["latest", false]).catch(() => null);
  const latestNum = blkLatest ? parseInt(blkLatest.number, 16) : 0;
  if (!latestNum) return r;

  if (r.status === "open") {
    r.status = "sealing";
    r.seedBlock = latestNum + TEAHOUSE.seedAheadBlocks;
    r.totalTickets = sum.totalTickets;
    r.poolTotalDai = sum.totalDai;
    r.prizeDai = sum.prizeDai;
    r.retainDai = sum.retainDai;
    await kv.put(K_ROUND(r.id), JSON.stringify(r));
    return r;
  }

  // 第 2 步：种子区块已出块 → 读取区块哈希，SHA-256 公平抽签出唯一必中赢家
  if (r.status === "sealing" && r.seedBlock > 0 && latestNum >= r.seedBlock) {
    const seedBlk = await rpc("eth_getBlockByNumber", [hex(r.seedBlock), false]).catch(() => null);
    if (!seedBlk || !seedBlk.hash) return r;
    const pick = await pickWinningTicket(sum.totalTickets, seedBlk.hash, r.id);
    const winEntry = pick ? findEntryByTicket(r.entries, pick.winTicket) : null;
    if (!winEntry) return r;

    r.status = "drawn";
    r.seedHash = low(seedBlk.hash);
    r.digest = pick.digest;
    r.totalTickets = sum.totalTickets;
    r.winTicket = pick.winTicket;
    r.winner = low(winEntry.a);
    r.winnerEntryId = winEntry.id;
    r.poolTotalDai = sum.totalDai;
    r.prizeDai = sum.prizeDai;
    r.retainDai = sum.retainDai;
    r.ailPxAtDraw = ailPx;
    r.estAilgns = sum.estAilgns;
    r.drawnAt = now;
    await kv.put(K_ROUND(r.id), JSON.stringify(r));
    await upsertHistory(kv, r);

    // 若开启 10% 留存滚存，自动结转至次日底池
    if (cfg.rolloverRetain && sum.retainDai > 0) {
      const nextId = currentRoundId(r.drawAt + 60e3);
      if (nextId && nextId !== r.id) {
        const nr = await loadRound(kv, nextId);
        if (!nr.rolledFrom || nr.rolledFrom.indexOf(r.id) < 0) {
          nr.rolloverDai = round2((nr.rolloverDai || 0) + sum.retainDai);
          nr.rolledFrom = (nr.rolledFrom || []).concat([r.id]);
          await kv.put(K_ROUND(nr.id), JSON.stringify(nr));
        }
      }
    }

    // 站内信通知幸运中奖者 + 提醒站长发 AiLGNS
    const msg = "🍵 恭喜你在「起源茶舍奖池计划」第 " + r.id + " 期抽中唯一大奖（奖券 #" + r.winTicket + "）！独享本期奖池 90% 奖金（" + r.prizeDai + " DAI，约 " + r.estAilgns + " AiLGNS），茶舍将折算 AiLGNS 发放到你的参与钱包。";
    try { await pushInbox(kv, r.winner, "sys", msg, "#/teahouse"); } catch (e) {}
    try { await alertOwner(kv, "🍵 起源茶舍 " + r.id + " 期已开奖：赢家 " + r.winner.slice(0, 8) + "…" + r.winner.slice(-4) + "（#" + r.winTicket + "/" + r.totalTickets + "），奖金 90% = " + r.prizeDai + " DAI（约 " + r.estAilgns + " AiLGNS），请到 #/teahouse/admin 发放并登记交易号。"); } catch (e) {}
    return r;
  }
  return r;
}

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const kv = env.TEAM_KV;
  const userAddr = low(u.searchParams.get("a") || "");
  const now = Date.now();
  const curId = currentRoundId(now);
  const prevId = prevRoundIdOf(curId);

  const [cfg, ailPx] = await Promise.all([loadCfg(kv), getAilgnsPrice(kv)]);

  // 若开启自动开奖，每次访问自动检查上一期（刚过 22:00）是否需要封榜或开奖
  let prevRound = null;
  if (kv && prevId) {
    if (cfg.autoDraw) {
      prevRound = await advanceRoundIfDue(kv, cfg, prevId, ailPx, false).catch(() => null);
    } else {
      prevRound = await loadRound(kv, prevId);
    }
  }

  const [curRound, histRaw, onChainBal] = await Promise.all([
    loadRound(kv, curId),
    kv ? kv.get(K_HIST, "json").catch(() => null) : null,
    getPoolOnChainBalances(cfg.poolAddr)
  ]);

  const pool = summarizePool(curRound, ailPx);
  const entries = (curRound.entries || []).slice().reverse();
  const myEntries = isAddr(userAddr) ? entries.filter((x) => low(x.a) === userAddr) : [];
  const myTickets = myEntries.reduce((s, x) => s + (Number(x.tickets) || 0), 0);
  const myDai = round2(myEntries.reduce((s, x) => s + (Number(x.dai) || 0), 0));
  const myChancePct = pool.totalTickets > 0 ? round2((myTickets / pool.totalTickets) * 100) : 0;

  // 若上一期刚刚正在封榜等待未来种子区块（约 5 秒），附带返回给前端自动轮询展示开奖动效
  const pendingDraw = (prevRound && prevRound.status === "sealing") ? {
    id: prevRound.id,
    seedBlock: prevRound.seedBlock,
    totalTickets: prevRound.totalTickets,
    poolTotalDai: prevRound.poolTotalDai,
    prizeDai: prevRound.prizeDai
  } : null;

  return J({
    ok: true,
    now,
    rules: {
      entryDai: TEAHOUSE.entryDai,
      maxBatchTickets: TEAHOUSE.maxBatchTickets,
      prizePct: Math.round(TEAHOUSE.prizeBps / 100),
      retainPct: Math.round(TEAHOUSE.retainBps / 100),
      drawHourBjt: TEAHOUSE.drawHourBjt,
      dai: TEAHOUSE.dai,
      ailgns: TEAHOUSE.ailgns
    },
    cfg: {
      open: !!cfg.poolAddr && !cfg.paused,
      poolAddr: cfg.poolAddr,
      poolDomain: cfg.poolDomain,
      autoDraw: cfg.autoDraw,
      rolloverRetain: cfg.rolloverRetain,
      paused: cfg.paused,
      notice: cfg.notice
    },
    ailPx,
    onChainBal,
    round: {
      id: curRound.id,
      drawAt: curRound.drawAt,
      msLeft: Math.max(0, curRound.drawAt - now),
      status: curRound.status,
      pool,
      injections: (curRound.injections || []).slice().reverse().slice(0, 40),
      entries: entries.slice(0, 80)
    },
    pendingDraw,
    me: isAddr(userAddr) ? { a: userAddr, tickets: myTickets, dai: myDai, chancePct: myChancePct, entries: myEntries } : null,
    history: (histRaw || []).slice(0, 30)
  });
}

export async function onRequestPost({ request, env }) {
  const kv = env.TEAM_KV;
  if (!kv) return J({ ok: false, error: "KV 未就绪" }, 503);
  let b = {};
  try { b = await request.json(); } catch (e) { return J({ ok: false, error: "请求格式错误" }, 400); }
  const action = String(b.action || "");
  const hdrKey = request.headers.get("x-key") || "";
  const cfg = await loadCfg(kv);

  // ── 1. 用户 5 DAI 参与入池（严格链上 Transfer 回执核验 + 防重放） ──
  if (action === "enter") {
    if (!cfg.poolAddr) return J({ ok: false, error: "起源茶舍奖池专户尚未绑定，当前仅限预览" }, 503);
    if (cfg.paused) return J({ ok: false, error: "当前奖池已暂停新参与，请留意茶舍公告" }, 503);
    const a = low(b.a), tx = low(b.tx);
    if (!isAddr(a) || !isTx(tx)) return J({ ok: false, error: "缺少钱包地址或交易哈希" }, 400);

    const blkFlag = getRefundBlockInfo(a);
    if (blkFlag && blkFlag.blocked) {
      return J({ ok: false, error: "安全拦截：该地址在平台风险/被盗名单中，禁止参与奖池（请换用安全钱包）" }, 403);
    }

    const existed = await kv.get(K_TX(tx), "json").catch(() => null);
    if (existed) return J({ ok: true, again: true, entry: existed });

    let rc = null, blk = null;
    try {
      rc = await rpc("eth_getTransactionReceipt", [tx]);
      if (rc && rc.blockNumber) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
    } catch (e) {
      return J({ ok: false, error: "链上节点繁忙，请 5 秒后重试（不会重复扣款）" }, 502);
    }
    if (!rc || rc.status !== "0x1" || !blk) {
      return J({ ok: false, error: "该笔 5 DAI 转账尚未上链确认，请几秒后重试" }, 400);
    }

    let paidWei = 0n;
    const fromTopic = padTopic(a), toTopic = padTopic(cfg.poolAddr);
    for (const lg of rc.logs || []) {
      if (low(lg.address) === TEAHOUSE.dai && lg.topics && lg.topics[0] === T_XFER && low(lg.topics[1]) === fromTopic && low(lg.topics[2]) === toTopic) {
        paidWei += BigInt(lg.data || "0x0");
      }
    }
    const paidDai = Number(paidWei / 10n ** 14n) / 1e4;
    const tickets = Math.floor((paidDai + 1e-6) / TEAHOUSE.entryDai);
    if (tickets < 1) {
      return J({ ok: false, error: "未在该笔交易中查到转入起源茶舍奖池的至少 " + TEAHOUSE.entryDai + " DAI" }, 400);
    }

    const txMs = parseInt(blk.timestamp, 16) * 1000;
    const rId = currentRoundId(Math.max(txMs, Date.now()));
    const r = await loadRound(kv, rId);
    if (r.status !== "open") {
      return J({ ok: false, error: "第 " + rId + " 期已封榜，请联系茶舍核对归期" }, 409);
    }
    const prevTotal = (r.entries || []).reduce((s, x) => s + (Number(x.tickets) || 0), 0);
    const entry = {
      id: "t_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      roundId: rId,
      a,
      dai: round2(paidDai),
      tickets,
      startNo: prevTotal + 1,
      endNo: prevTotal + tickets,
      tx,
      blk: parseInt(rc.blockNumber, 16),
      t: txMs
    };
    r.entries = (r.entries || []).concat([entry]);
    await kv.put(K_ROUND(rId), JSON.stringify(r));
    await kv.put(K_TX(tx), JSON.stringify(entry));
    return J({ ok: true, entry, roundId: rId });
  }

  // ── 以下均为站长管理接口（需 FEEDBACK_KEY / BACKUP_KEY） ──
  if (!keyOk(env, b.key || hdrKey)) return J({ ok: false, error: "管理口令不对" }, 403);

  if (action === "admin_cfg") {
    const poolAddr = b.poolAddr ? low(b.poolAddr) : "";
    if (poolAddr && !isAddr(poolAddr)) return J({ ok: false, error: "奖池钱包地址格式不对（需 0x 开头 42 位）" }, 400);
    const nextCfg = {
      poolAddr,
      poolDomain: String(b.poolDomain || "").trim().toLowerCase().slice(0, 48),
      autoDraw: b.autoDraw !== false,
      rolloverRetain: b.rolloverRetain !== false,
      paused: !!b.paused,
      notice: String(b.notice || "").trim().slice(0, 240),
      updatedAt: Date.now()
    };
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    return J({ ok: true, cfg: nextCfg });
  }

  if (action === "admin_inject") {
    const src = b.src === "profit" ? "profit" : "self";
    const amt = round2(Number(b.amt));
    const tx = b.tx ? low(b.tx) : "";
    const note = String(b.note || "").trim().slice(0, 120);
    const rId = String(b.roundId || currentRoundId(Date.now()));
    if (!(amt > 0) || amt > 1e7) return J({ ok: false, error: "注入金额必须大于 0 DAI" }, 400);
    if (tx && !isTx(tx)) return J({ ok: false, error: "交易哈希格式不对（可留空，或填 0x 开头 66 位）" }, 400);

    const r = await loadRound(kv, rId);
    if (r.status !== "open") return J({ ok: false, error: "第 " + rId + " 期已封榜，请注入到当前开放期" }, 409);
    const inj = {
      id: "i_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 5),
      src,
      amt,
      tx,
      note: note || (src === "profit" ? "外部利润回馈注入" : "茶舍自有资金注入"),
      t: Date.now()
    };
    r.injections = (r.injections || []).concat([inj]);
    await kv.put(K_ROUND(rId), JSON.stringify(r));
    return J({ ok: true, injection: inj, roundId: rId });
  }

  if (action === "admin_del_inject") {
    const rId = String(b.roundId || currentRoundId(Date.now()));
    const id = String(b.id || "");
    const r = await loadRound(kv, rId);
    if (r.status !== "open") return J({ ok: false, error: "已封榜期不可删除注资记录" }, 409);
    r.injections = (r.injections || []).filter((x) => x.id !== id);
    await kv.put(K_ROUND(rId), JSON.stringify(r));
    return J({ ok: true });
  }

  if (action === "admin_draw") {
    const rId = String(b.roundId || currentRoundId(Date.now()));
    const ailPx = await getAilgnsPrice(kv);
    const res = await advanceRoundIfDue(kv, cfg, rId, ailPx, true);
    return J({ ok: true, round: res });
  }

  if (action === "admin_payout") {
    const rId = String(b.roundId || "");
    const paidAilgns = round4(Number(b.paidAilgns));
    const payoutTx = low(b.payoutTx || "");
    if (!rId || !(paidAilgns > 0) || !isTx(payoutTx)) {
      return J({ ok: false, error: "请填写期号、实发 AiLGNS 数量和有效的发放交易哈希" }, 400);
    }
    const r = await loadRound(kv, rId);
    if (r.status !== "drawn" && r.status !== "paid") {
      return J({ ok: false, error: "该期尚未开奖，不能登记发奖" }, 409);
    }
    r.status = "paid";
    r.paidAilgns = paidAilgns;
    r.payoutTx = payoutTx;
    r.paidAt = Date.now();
    await kv.put(K_ROUND(rId), JSON.stringify(r));
    await upsertHistory(kv, r);
    if (isAddr(r.winner)) {
      try {
        await pushInbox(kv, r.winner, "sys", "🎉 「起源茶舍奖池」第 " + rId + " 期大奖 " + paidAilgns + " AiLGNS 已发放至你的钱包，可在中文账本核验交易。", "#/teahouse");
      } catch (e) {}
    }
    return J({ ok: true, round: r });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}
