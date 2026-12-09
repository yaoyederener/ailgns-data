// 🤝 撮合 LP · 442 分账接口（普通 EOA 专户模式，零自定义合约，全链路链上回执核验）
//   GET  /api/lpmatch[?a=钱包]           → 公开专户余额/Gauge质押/可撮合额度/分账公示 + 当前钱包仓位与待领收益
//   POST { action: "join", ... }         → 链上核验客户转入 gLGNS/LGNS 到专户的 Transfer 回执 → 登记待组池仓位
//   POST { action: "request_claim", ...} → 客户/提供方免 Gas 签名申请领取已结清收益
//   POST { action: "request_exit", ... } → 客户到期免 Gas 签名申请撤出本金
//   POST { action: "set_config" | "mark_staked" | "mark_refunded" | "settle_unlock" | "mark_paid" | "mark_exited", ... }
//        → 仅允许站长口令（FEEDBACK_KEY）或站长/专户钱包 EIP-191 签名操作；所有资金动作均链上查回执防误录防重放

import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { recoverAddress } from "../../lib/evmsig.js";
import { pushInbox } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { LPMATCH, splitSettlement, claimText, exitText, adminText } from "../../lib/lpmatch.js";

const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const K_CFG     = "lpmatch:cfg";
const K_POS     = "lpmatch:pos";
const K_SETTLES = "lpmatch:settles";
const K_PAYOUTS = "lpmatch:payouts";
const K_ACCTS   = "lpmatch:accts"; // { leader: { earned, paid }, platform: { earned, paid, recouped } }

const SEL = {
  bal: "0x70a08231",
  reserves: "0x0902f1ac",
  lpOf: "0x963fdeb3",
  pending: "0xb3204c26",
  turbClaimed: "0x9886c2a5"
};

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const isTx = (s) => /^0x[0-9a-f]{64}$/.test(low(s));
const pad = (a) => "0x" + low(a).replace(/^0x/, "").padStart(64, "0");
const padRaw = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const r6 = (v) => Math.floor((Number(v) || 0) * 1e6 + 1e-9) / 1e6;
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function bi(h) { try { return h && h.length >= 3 ? BigInt(h) : 0n; } catch (e) { return 0n; } }
function word(h, i) { return "0x" + String(h || "").slice(2 + i * 64, 66 + i * 64); }
function toDec(wei, dec) {
  const b = BigInt(wei || 0n);
  if (b <= 0n) return 0;
  const d = BigInt(dec);
  const scale = dec >= 6 ? 10n ** (d - 6n) : 1n;
  if (dec >= 6) return Number(b / scale) / 1e6;
  return Number(b) / Math.pow(10, dec);
}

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
      if (j.error) throw new Error(j.error.message || "RPC_ERR");
      return j.result;
    } catch (e) { err = e; }
  }
  throw err || new Error("RPC_FAIL");
}

async function loadCfg(kv) {
  const saved = kv ? await kv.get(K_CFG, "json") : null;
  const vault = low((saved && saved.vault) || LPMATCH.defaultVault || "");
  const leader = low((saved && saved.leader) || vault || "");
  const operator = low((saved && saved.operator) || vault || LPMATCH.owner);
  const recoupBps = Math.max(LPMATCH.minRecoupBps, Math.min(LPMATCH.maxRecoupBps, Number(saved && saved.recoupBps) || LPMATCH.defaultRecoupBps));
  const lockDays = Math.max(LPMATCH.minLockDays, Math.min(LPMATCH.maxLockDays, Number(saved && saved.lockDays) || LPMATCH.defaultLockDays));
  const paused = !!(saved && saved.paused);
  const note = String((saved && saved.note) || "");
  return { vault, leader, operator, recoupBps, lockDays, paused, note, updatedAt: (saved && saved.updatedAt) || 0 };
}

async function loadAccts(kv) {
  const a = (kv ? await kv.get(K_ACCTS, "json") : null) || {};
  return {
    leader: { earned: r6(a.leader && a.leader.earned), paid: r6(a.leader && a.leader.paid) },
    platform: { earned: r6(a.platform && a.platform.earned), paid: r6(a.platform && a.platform.paid), recouped: r6(a.platform && a.platform.recouped) }
  };
}

// 批量读取专户钱包实时链上状态（余额、Gauge 质押、待领排放、涡轮待激活、实时币价）
async function readVaultChain(vault) {
  const baseCalls = [
    [LPMATCH.contracts.pairDai, SEL.reserves],
    [LPMATCH.pools.glgns.pair, SEL.reserves],
    [LPMATCH.pools.lgns.pair, SEL.reserves]
  ];
  const vCalls = isAddr(vault) ? [
    [LPMATCH.tokens.ailgns.addr, SEL.bal + padRaw(vault)],
    [LPMATCH.tokens.dai.addr,    SEL.bal + padRaw(vault)],
    [LPMATCH.tokens.glgns.addr,  SEL.bal + padRaw(vault)],
    [LPMATCH.tokens.lgns.addr,   SEL.bal + padRaw(vault)],
    [LPMATCH.contracts.gaugeMgr, SEL.lpOf + padRaw(LPMATCH.pools.glgns.pair) + padRaw(vault)],
    [LPMATCH.contracts.gaugeMgr, SEL.lpOf + padRaw(LPMATCH.pools.lgns.pair) + padRaw(vault)],
    [LPMATCH.contracts.gaugeMgr, SEL.pending + padRaw(LPMATCH.pools.glgns.pair) + padRaw(vault)],
    [LPMATCH.contracts.gaugeMgr, SEL.pending + padRaw(LPMATCH.pools.lgns.pair) + padRaw(vault)],
    [LPMATCH.contracts.turbine,  SEL.turbClaimed + padRaw(vault)]
  ] : [];

  const all = baseCalls.concat(vCalls);
  const res = await Promise.all(all.map(([to, data]) => rpc("eth_call", [{ to, data }, "latest"]).catch(() => "")));

  const rDaiA = bi(word(res[0], 0)), rDaiB = bi(word(res[0], 1));
  const ailPx = rDaiA > 0n && rDaiB > 0n ? toDec(rDaiB, 18) / toDec(rDaiA, 18) : 900;

  const r0G = bi(word(res[1], 0)), r1G = bi(word(res[1], 1));
  const glgnsPx = r0G > 0n && r1G > 0n ? (toDec(r0G, 18) * ailPx) / toDec(r1G, 18) : 0;

  const r0L = bi(word(res[2], 0)), r1L = bi(word(res[2], 1));
  const lgnsPx = r0L > 0n && r1L > 0n ? (toDec(r0L, 18) * ailPx) / toDec(r1L, 9) : 0;

  const out = {
    ailPx, glgnsPx, lgnsPx,
    reserves: {
      glgns: { r0: r0G.toString(), r1: r1G.toString() },
      lgns:  { r0: r0L.toString(), r1: r1L.toString() }
    },
    vault: null
  };

  if (isAddr(vault)) {
    const o = 3;
    out.vault = {
      ailBal:       toDec(bi(res[o]), 18),
      daiBal:       toDec(bi(res[o + 1]), 18),
      glgnsBal:     toDec(bi(res[o + 2]), 18),
      lgnsBal:      toDec(bi(res[o + 3]), 9),
      lpGlgns:      bi(res[o + 4]).toString(),
      lpLgns:       bi(res[o + 5]).toString(),
      pendGlgns:    toDec(bi(res[o + 6]), 18),
      pendLgns:     toDec(bi(res[o + 7]), 18),
      turbClaimed:  toDec(bi(res[o + 8]), 18)
    };
  }
  return out;
}

// 管理员鉴权：支持 FEEDBACK_KEY/BACKUP_KEY 口令 或 站长/专户/运营钱包 EIP-191 签名（15 分钟有效）
function adminKeyMatch(env, k) {
  return !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));
}
function verifyAdmin(env, cfg, b, hdrKey) {
  if (adminKeyMatch(env, b.key || hdrKey)) return { ok: true, by: "key" };
  const a = low(b.adminAddr || b.a), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  if (!isAddr(a) || !sig) return { ok: false, error: "需要站长/专户钱包签名或管理口令" };
  const allowed = [low(LPMATCH.owner), low(cfg.vault), low(cfg.operator)].filter(isAddr);
  if (allowed.indexOf(a) < 0) return { ok: false, error: "当前钱包不是撮合专户或管理员钱包" };
  if (!(Math.abs(Date.now() - ts) < 900e3)) return { ok: false, error: "管理签名已过期，请重新点击确认" };
  let who = "";
  try { who = low(recoverAddress(adminText(a, b.action, b.ref || b.posId || b.tx || b.payoutId || "-", ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return { ok: false, error: "钱包签名校验未通过" };
  return { ok: true, by: a };
}

// 校验链上 ERC-20 Transfer 总额
function sumTransfer(rc, tokenAddr, fromAddr, toAddr) {
  let sum = 0n;
  const tk = low(tokenAddr), fp = fromAddr ? pad(fromAddr) : null, tp = toAddr ? pad(toAddr) : null;
  for (const l of (rc && rc.logs) || []) {
    if (low(l.address) !== tk || !l.topics || l.topics.length < 3) continue;
    if (low(l.topics[0]) !== T_XFER) continue;
    if (fp && low(l.topics[1]) !== fp) continue;
    if (tp && low(l.topics[2]) !== tp) continue;
    sum += bi(l.data);
  }
  return sum;
}

function userSummaryOf(positions, payouts, addr) {
  const a = low(addr);
  let earned = 0, paid = 0, activeCount = 0, pendingCount = 0;
  for (const p of positions) {
    if (low(p.customer) !== a) continue;
    earned = r6(earned + (Number(p.earnedAil) || 0));
    paid = r6(paid + (Number(p.paidAil) || 0));
    if (p.status === "active" || p.status === "exit_requested") activeCount++;
    if (p.status === "pending_stake") pendingCount++;
  }
  let reqLocked = 0;
  for (const py of payouts) {
    if (py.role === "customer" && low(py.to) === a && py.status === "requested") {
      reqLocked = r6(reqLocked + (Number(py.amtAil) || 0));
    }
  }
  const unpaid = r6(Math.max(0, earned - paid));
  const claimable = r6(Math.max(0, unpaid - reqLocked));
  return { earnedAil: earned, paidAil: paid, reqLockedAil: reqLocked, claimableAil: claimable, activeCount, pendingCount };
}

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const a = low(u.searchParams.get("a"));
  const kv = env.TEAM_KV;
  const cfg = await loadCfg(kv);

  let chain = null;
  try { chain = await readVaultChain(cfg.vault); } catch (e) { chain = null; }

  const [positions0, settles0, payouts0, accts] = kv
    ? await Promise.all([kv.get(K_POS, "json"), kv.get(K_SETTLES, "json"), kv.get(K_PAYOUTS, "json"), loadAccts(kv)])
    : [[], [], [], { leader: { earned: 0, paid: 0 }, platform: { earned: 0, paid: 0, recouped: 0 } }];

  const positions = Array.isArray(positions0) ? positions0 : [];
  const settles = Array.isArray(settles0) ? settles0 : [];
  const payouts = Array.isArray(payouts0) ? payouts0 : [];

  let activePositions = 0, pendingStakeCount = 0, exitReqCount = 0;
  let pendingAilReserve = 0, unpaidCustAil = 0;
  for (const p of positions) {
    if (p.status === "active" || p.status === "exit_requested") activePositions++;
    if (p.status === "pending_stake") {
      pendingStakeCount++;
      pendingAilReserve = r6(pendingAilReserve + (Number(p.ailEst) || 0));
    }
    if (p.status === "exit_requested") exitReqCount++;
    unpaidCustAil = r6(unpaidCustAil + Math.max(0, (Number(p.earnedAil) || 0) - (Number(p.paidAil) || 0)));
  }

  const unpaidLeadAil = r6(Math.max(0, accts.leader.earned - accts.leader.paid));
  const unpaidPlatAil = r6(Math.max(0, accts.platform.earned - accts.platform.paid));
  const reservedRewardAil = r6(unpaidCustAil + unpaidLeadAil + unpaidPlatAil);
  const vaultAil = (chain && chain.vault) ? chain.vault.ailBal : 0;
  const availableMatchAil = r6(Math.max(0, vaultAil - reservedRewardAil - pendingAilReserve));

  let totalSettledGrossAil = 0, totalDistributedNetAil = 0;
  for (const st of settles) {
    totalSettledGrossAil = r6(totalSettledGrossAil + (Number(st.grossAil) || 0));
    totalDistributedNetAil = r6(totalDistributedNetAil + (Number(st.netAil) || 0));
  }

  const hdrKey = request.headers.get("x-key") || "";
  const keyOk = adminKeyMatch(env, hdrKey);
  const isAdmin = keyOk || (isAddr(a) && (a === low(LPMATCH.owner) || (isAddr(cfg.vault) && a === cfg.vault) || (isAddr(cfg.operator) && a === cfg.operator)));
  const isLeader = isAdmin || (isAddr(a) && a === cfg.leader);

  const resp = {
    ok: true,
    open: Boolean(isAddr(cfg.vault) && !cfg.paused),
    noKv: !kv,
    cfg: {
      vault: cfg.vault,
      leader: cfg.leader,
      operator: cfg.operator,
      owner: LPMATCH.owner,
      recoupBps: cfg.recoupBps,
      lockDays: cfg.lockDays,
      paused: cfg.paused,
      note: cfg.note,
      updatedAt: cfg.updatedAt || 0,
      custBps: LPMATCH.custBps,
      leadBps: LPMATCH.leadBps,
      platBps: LPMATCH.platBps,
      minSideDai: LPMATCH.minSideDai
    },
    chain,
    quota: {
      vaultAilBal: vaultAil,
      reservedRewardAil,
      pendingAilReserve,
      availableMatchAil
    },
    stats: {
      totalPositions: positions.length,
      activePositions,
      pendingStakeCount,
      exitReqCount,
      totalSettledGrossAil,
      totalDistributedNetAil,
      custUnpaidAil: unpaidCustAil,
      leaderAcct: accts.leader,
      platformAcct: accts.platform
    },
    settles: settles.slice(0, 30),
    isAdmin,
    isLeader,
    myPositions: isAddr(a) ? positions.filter((p) => low(p.customer) === a) : [],
    mySummary: isAddr(a) ? userSummaryOf(positions, payouts, a) : null,
    myPayouts: isAddr(a) ? payouts.filter((py) => low(py.to) === a).slice(0, 40) : []
  };

  if (isAdmin) {
    resp.allPositions = positions.slice(0, 300);
    resp.allPayouts = payouts.slice(0, 150);
  } else if (isLeader) {
    // 提供方也可查看所有在押撮合总览（脱敏显示客户短地址）与自己的收益
    resp.leaderPositions = positions.slice(0, 200).map((p) => ({
      id: p.id, poolId: p.poolId, customer: p.customer.slice(0, 6) + "…" + p.customer.slice(-4),
      tokBAmt: p.tokBAmt, ailEst: p.ailEst, ailUsed: p.ailUsed, lpShares: p.lpShares,
      status: p.status, depositAt: p.depositAt, stakedAt: p.stakedAt, unlockAt: p.unlockAt, stakeTx: p.stakeTx
    }));
  }

  return J(resp);
}

// 1. 客户转入 gLGNS / LGNS 登记撮合（100% 链上回执校验 + 防重放）
async function handleJoin(kv, cfg, b) {
  if (!isAddr(cfg.vault)) return J({ ok: false, error: "撮合专户钱包尚未绑定，请等待站长启用" }, 503);
  if (cfg.paused) return J({ ok: false, error: "撮合 LP 当前暂停新单接入，已有仓位收益与撤出不受影响" }, 400);

  const a = low(b.a), poolId = b.poolId === "lgns" ? "lgns" : b.poolId === "glgns" ? "glgns" : "", tx = low(b.tx);
  if (!isAddr(a) || !poolId || !isTx(tx)) return J({ ok: false, error: "缺少钱包地址、池子或交易哈希" }, 400);

  const pool = LPMATCH.pools[poolId];
  const tok = LPMATCH.tokens[pool.tokB];

  const dup = await kv.get("lpmatch:tx:" + tx);
  if (dup) {
    const pos = ((await kv.get(K_POS, "json")) || []).find((x) => x.depositTx === tx);
    return J({ ok: true, again: true, position: pos || null });
  }

  let rc, blk;
  try {
    rc = await rpc("eth_getTransactionReceipt", [tx]);
    if (rc) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
  } catch (e) {
    return J({ ok: false, error: "读链超时，请 3 秒后重试（不会重复扣币）" }, 502);
  }
  if (!rc || rc.status !== "0x1" || !blk) {
    return J({ ok: false, error: "这笔转账尚未在链上确认成功，请稍候几秒再试" }, 400);
  }

  const paidWei = sumTransfer(rc, tok.addr, a, cfg.vault);
  if (paidWei <= 0n) {
    return J({ ok: false, error: "链上回执未查到从你钱包转给撮合专户的 " + tok.sym + " 记录" }, 400);
  }
  const tokBAmtNum = toDec(paidWei, tok.dec);

  // 读当前实时储备估算配对 AiLGNS 与 DAI 价值
  let ailEst = 0, sideDai = 0;
  try {
    const ch = await readVaultChain(cfg.vault);
    const rv = ch.reserves[poolId];
    const r0 = bi(rv.r0), r1 = bi(rv.r1);
    if (r0 > 0n && r1 > 0n) {
      const ailWei = (paidWei * r0) / r1;
      ailEst = r6(toDec(ailWei, 18));
      sideDai = ailEst * ch.ailPx;
    }
  } catch (e) { /* 价格读不到则放行后续人工核验 */ }

  if (sideDai > 0 && sideDai < LPMATCH.minSideDaiGrace) {
    return J({ ok: false, error: "单边投入约 " + sideDai.toFixed(1) + " DAI，低于最低门槛（需 ≥" + LPMATCH.minSideDai + " DAI，确保双边 LP ≥100 DAI 过官方质押门槛）；请联系统筹退回或补足" }, 400);
  }

  const now = parseInt(blk.timestamp, 16) * 1000 || Date.now();
  const id = "LP-" + Date.now().toString(36).toUpperCase() + "-" + tx.slice(2, 6).toUpperCase();
  const pos = {
    id,
    poolId,
    customer: a,
    leader: cfg.leader || cfg.vault,
    tokBSym: tok.sym,
    tokBDec: tok.dec,
    tokBWei: paidWei.toString(),
    tokBAmt: tokBAmtNum.toFixed(tok.dec === 9 ? 2 : 6).replace(/\.?0+$/, ""),
    ailEst,
    ailUsed: 0,
    sideDaiEst: Math.round(sideDai * 100) / 100,
    lpShares: "0",
    depositTx: tx,
    depositAt: now,
    stakeTx: "",
    stakedAt: 0,
    lockDays: cfg.lockDays,
    unlockAt: 0,
    status: "pending_stake",
    earnedAil: 0,
    paidAil: 0,
    exitReqAt: 0,
    exitTx: "",
    returnTokBTx: "",
    returnTokBAmt: "",
    returnAilAmt: "",
    refundTx: "",
    note: ""
  };

  const list = (await kv.get(K_POS, "json")) || [];
  list.unshift(pos);
  await kv.put(K_POS, JSON.stringify(list.slice(0, 1000)));
  await kv.put("lpmatch:tx:" + tx, id);

  try {
    await pushInbox(kv, a, "sys", "🤝 你的撮合 LP 订单 " + id + "（" + pos.tokBAmt + " " + tok.sym + " · " + pool.name + "）已核验到账，运营配对 AiLGNS 质押进官方池后会第一时间通知你。", "#/lpmatch");
  } catch (e) {}
  try {
    await alertOwner(env, "🤝 新撮合 LP 订单 " + id + "：客户 " + a.slice(0, 8) + "… 转入 " + pos.tokBAmt + " " + tok.sym + "（约 " + Math.round(sideDai) + " DAI，需配约 " + ailEst + " AiLGNS），请打开 #/lpmatch 工作台一键加池质押。");
  } catch (e) {}

  return J({ ok: true, position: pos });
}

// 2. 客户或提供方免 Gas 签名申请领取已结清收益
async function handleRequestClaim(env, kv, cfg, b) {
  const a = low(b.a), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  const role = b.role === "leader" ? "leader" : "customer";
  const amtStr = String(b.amt || "").trim(), amt = r6(Number(amtStr));
  if (!isAddr(a) || !(amt > 0) || !sig) return J({ ok: false, error: "请填正确的领取数量并完成钱包签名" }, 400);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击申请" }, 400);

  let who = "";
  try { who = low(recoverAddress(claimText(a, amtStr, ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "签名与当前钱包不匹配" }, 400);

  const [positions, payouts, accts] = await Promise.all([
    kv.get(K_POS, "json").then((x) => x || []),
    kv.get(K_PAYOUTS, "json").then((x) => x || []),
    loadAccts(kv)
  ]);

  let avail = 0;
  if (role === "leader") {
    if (a !== cfg.leader && a !== low(LPMATCH.owner) && a !== cfg.vault) {
      return J({ ok: false, error: "当前钱包不是提供方（Leader）收款地址" }, 403);
    }
    const locked = payouts.filter((x) => x.role === "leader" && x.status === "requested").reduce((s, x) => r6(s + x.amtAil), 0);
    avail = r6(Math.max(0, accts.leader.earned - accts.leader.paid - locked));
  } else {
    avail = userSummaryOf(positions, payouts, a).claimableAil;
  }

  if (amt > avail + 1e-6) {
    return J({ ok: false, error: "超出当前可申请领取余额（最多可领 " + avail.toFixed(6) + " AiLGNS）" }, 400);
  }

  const py = {
    id: "PY-" + Date.now().toString(36).toUpperCase(),
    role,
    to: a,
    amtAil: amt,
    status: "requested",
    reqAt: Date.now(),
    paidAt: 0,
    payTx: ""
  };
  payouts.unshift(py);
  await kv.put(K_PAYOUTS, JSON.stringify(payouts.slice(0, 500)));

  try {
    await alertOwner(env, "💸 撮合 LP 提现申请 " + py.id + "（" + (role === "leader" ? "提供方" : "客户") + " " + a.slice(0, 8) + "…）：申请领取 " + amt + " AiLGNS，请打开 #/lpmatch 工作台一键打款。");
  } catch (e) {}

  return J({ ok: true, payout: py });
}

// 3. 客户到期免 Gas 签名申请撤出本金
async function handleRequestExit(env, kv, b) {
  const a = low(b.a), posId = String(b.posId || "").trim(), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  if (!isAddr(a) || !posId || !sig) return J({ ok: false, error: "缺少仓位编号或签名" }, 400);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击" }, 400);

  let who = "";
  try { who = low(recoverAddress(exitText(a, posId, ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "签名与仓位钱包不匹配" }, 400);

  const positions = (await kv.get(K_POS, "json")) || [];
  const pos = positions.find((x) => x.id === posId);
  if (!pos) return J({ ok: false, error: "找不到这个仓位" }, 404);
  if (low(pos.customer) !== a) return J({ ok: false, error: "只能操作自己的仓位" }, 403);
  if (pos.status !== "active") return J({ ok: false, error: "当前仓位状态不可申请撤出" }, 400);
  if (pos.unlockAt && Date.now() < pos.unlockAt) {
    return J({ ok: false, error: "尚未到达锁仓解锁时间，解锁日后即可一键申请撤出" }, 400);
  }

  pos.status = "exit_requested";
  pos.exitReqAt = Date.now();
  await kv.put(K_POS, JSON.stringify(positions));

  try {
    await alertOwner(env, "📤 撮合 LP 到期撤出申请：" + pos.id + "（客户 " + a.slice(0, 8) + "…，" + pos.tokBAmt + " " + pos.tokBSym + "），请到 #/lpmatch 工作台执行撤池返还。");
  } catch (e) {}

  return J({ ok: true, position: pos });
}

// 4. 管理员 / 专户工作台动作（全部链上回执核验）
async function handleAdmin(env, kv, cfg, b, hdrKey) {
  const auth = verifyAdmin(env, cfg, b, hdrKey);
  if (!auth.ok) return J({ ok: false, error: auth.error }, 403);

  const act = b.action;

  if (act === "set_config") {
    const vault = b.vault !== undefined ? low(String(b.vault).trim()) : cfg.vault;
    const leader = b.leader !== undefined ? low(String(b.leader).trim()) : cfg.leader;
    const operator = b.operator !== undefined ? low(String(b.operator).trim()) : cfg.operator;
    if (vault && !isAddr(vault)) return J({ ok: false, error: "专户普通地址格式不对（需 0x 开头 42 位）" }, 400);
    if (leader && !isAddr(leader)) return J({ ok: false, error: "提供方（领导）收款地址格式不对" }, 400);
    if (operator && !isAddr(operator)) return J({ ok: false, error: "运营垫资钱包地址格式不对" }, 400);

    const recoupBps = b.recoupBps !== undefined
      ? Math.max(LPMATCH.minRecoupBps, Math.min(LPMATCH.maxRecoupBps, Math.round(Number(b.recoupBps))))
      : cfg.recoupBps;
    const lockDays = b.lockDays !== undefined
      ? Math.max(LPMATCH.minLockDays, Math.min(LPMATCH.maxLockDays, Math.round(Number(b.lockDays))))
      : cfg.lockDays;
    const paused = b.paused !== undefined ? !!b.paused : cfg.paused;
    const note = b.note !== undefined ? String(b.note).slice(0, 200) : cfg.note;

    const nextCfg = {
      vault,
      leader: leader || vault,
      operator: operator || vault || LPMATCH.owner,
      owner: LPMATCH.owner,
      recoupBps,
      lockDays,
      paused,
      note,
      updatedAt: Date.now(),
      custBps: LPMATCH.custBps,
      leadBps: LPMATCH.leadBps,
      platBps: LPMATCH.platBps,
      minSideDai: LPMATCH.minSideDai
    };
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    // 立即同步读一次新专户链上余额并返回，彻底绕开 Cloudflare KV 边缘节点几十秒同步延迟
    let chain = null;
    try { chain = await readVaultChain(vault); } catch (e) { chain = null; }
    return J({ ok: true, cfg: nextCfg, chain });
  }

  if (act === "mark_staked") {
    const posId = String(b.posId || "").trim(), stakeTx = low(b.stakeTx || b.tx || "");
    if (!posId || !isTx(stakeTx)) return J({ ok: false, error: "缺少仓位编号或质押交易号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    if (await kv.get("lpmatch:stx:" + stakeTx)) return J({ ok: false, error: "这笔质押交易号已经登记过，不能重复绑定" }, 400);

    const positions = (await kv.get(K_POS, "json")) || [];
    const pos = positions.find((x) => x.id === posId);
    if (!pos) return J({ ok: false, error: "找不到这个仓位" }, 404);
    if (pos.status !== "pending_stake") return J({ ok: false, error: "该仓位已处理过" }, 400);

    const pool = LPMATCH.pools[pos.poolId];
    let rc, blk;
    try {
      rc = await rpc("eth_getTransactionReceipt", [stakeTx]);
      if (rc) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
    } catch (e) { return J({ ok: false, error: "读链失败，请重试" }, 502); }
    if (!rc || rc.status !== "0x1" || !blk) return J({ ok: false, error: "链上未确认该笔质押交易" }, 400);

    const lpWei = sumTransfer(rc, pool.pair, cfg.vault, LPMATCH.contracts.gaugeMgr);
    if (lpWei <= 0n) {
      return J({ ok: false, error: "该笔交易回执中未查到专户向官方 Gauge 质押 " + pool.name + " LP 的记录" }, 400);
    }

    const stakedAt = parseInt(blk.timestamp, 16) * 1000 || Date.now();
    pos.status = "active";
    pos.lpShares = lpWei.toString();
    pos.stakeTx = stakeTx;
    pos.stakedAt = stakedAt;
    pos.unlockAt = stakedAt + (pos.lockDays || cfg.lockDays) * 86400e3;
    if (Number(b.ailUsed) > 0) pos.ailUsed = r6(Number(b.ailUsed));
    else if (!pos.ailUsed) pos.ailUsed = pos.ailEst;

    await kv.put(K_POS, JSON.stringify(positions));
    await kv.put("lpmatch:stx:" + stakeTx, posId);

    try {
      await pushInbox(kv, pos.customer, "sys", "✅ 你的撮合 LP 仓位 " + pos.id + " 已完成官方质押（配对约 " + pos.ailUsed + " AiLGNS），即日起参与每日 442 分红！", "#/lpmatch");
    } catch (e) {}

    return J({ ok: true, position: pos });
  }

  if (act === "mark_refunded") {
    const posId = String(b.posId || "").trim(), refundTx = low(b.refundTx || b.tx || "");
    if (!posId || !isTx(refundTx)) return J({ ok: false, error: "缺少仓位编号或退币交易号" }, 400);
    if (await kv.get("lpmatch:etx:" + refundTx)) return J({ ok: false, error: "这笔退币交易号已使用过" }, 400);

    const positions = (await kv.get(K_POS, "json")) || [];
    const pos = positions.find((x) => x.id === posId);
    if (!pos || pos.status !== "pending_stake") return J({ ok: false, error: "仅待组池仓位可执行原路退回" }, 400);

    const tok = LPMATCH.tokens[LPMATCH.pools[pos.poolId].tokB];
    const rc = await rpc("eth_getTransactionReceipt", [refundTx]).catch(() => null);
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认退币交易" }, 400);
    const backWei = sumTransfer(rc, tok.addr, cfg.vault, pos.customer);
    if (backWei <= 0n) return J({ ok: false, error: "回执未查到专户退回 " + tok.sym + " 给客户的记录" }, 400);

    pos.status = "refunded";
    pos.refundTx = refundTx;
    pos.note = String(b.note || "未组池，已原路退回").slice(0, 120);
    await kv.put(K_POS, JSON.stringify(positions));
    await kv.put("lpmatch:etx:" + refundTx, posId);

    try {
      await pushInbox(kv, pos.customer, "sys", "↩️ 你的撮合 LP 订单 " + pos.id + " 已原路退回 " + toDec(backWei, tok.dec).toFixed(tok.dec === 9 ? 2 : 6) + " " + tok.sym + " 至你的钱包。", "#/lpmatch");
    } catch (e) {}

    return J({ ok: true, position: pos });
  }

  if (act === "settle_unlock") {
    const unlockTx = low(b.unlockTx || b.tx || "");
    const poolId = b.poolId === "glgns" || b.poolId === "lgns" ? b.poolId : "all";
    if (!isTx(unlockTx)) return J({ ok: false, error: "缺少涡轮解锁交易号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    if (await kv.get("lpmatch:utx:" + unlockTx)) return J({ ok: false, error: "这笔解锁交易已经完成过 442 分账，不能重复结算" }, 400);

    let rc, blk;
    try {
      rc = await rpc("eth_getTransactionReceipt", [unlockTx]);
      if (rc) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
    } catch (e) { return J({ ok: false, error: "读链失败，请重试" }, 502); }
    if (!rc || rc.status !== "0x1" || !blk) return J({ ok: false, error: "链上未确认该笔解锁交易" }, 400);

    // 核验该笔交易中从官方 Turbine 或 LFEO 转进专户的 AiLGNS 真实总额
    const fromTurb = sumTransfer(rc, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.turbine, cfg.vault);
    const fromLfeo = sumTransfer(rc, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.lfeo, cfg.vault);
    const grossWei = fromTurb + fromLfeo;
    if (grossWei <= 0n) {
      return J({ ok: false, error: "回执未查到从官方涡轮/LFEO 解锁转入专户的 AiLGNS 记录" }, 400);
    }

    const grossAil = toDec(grossWei, 18);
    const bps = b.recoupBps !== undefined ? Number(b.recoupBps) : cfg.recoupBps;

    const [positions, settles, accts] = await Promise.all([
      kv.get(K_POS, "json").then((x) => x || []),
      kv.get(K_SETTLES, "json").then((x) => x || []),
      loadAccts(kv)
    ]);

    const active = positions.filter((p) => (p.status === "active" || p.status === "exit_requested") && (poolId === "all" || p.poolId === poolId));
    if (!active.length) {
      return J({ ok: false, error: "当前所选池子没有在押活跃仓位，无法按仓位切分" }, 400);
    }

    const res = splitSettlement(grossAil, bps, active);
    const allocMap = {};
    for (const al of res.allocs) allocMap[al.posId] = al.amt;

    const notified = {};
    for (const p of positions) {
      const add = allocMap[p.id];
      if (add > 0) {
        p.earnedAil = r6((Number(p.earnedAil) || 0) + add);
        notified[low(p.customer)] = r6((notified[low(p.customer)] || 0) + add);
      }
    }

    accts.leader.earned = r6(accts.leader.earned + res.leadTotal);
    accts.platform.earned = r6(accts.platform.earned + res.platTotal);
    accts.platform.recouped = r6(accts.platform.recouped + res.recoupAil);

    const round = {
      id: "ST-" + Date.now().toString(36).toUpperCase(),
      poolId,
      unlockTx,
      at: parseInt(blk.timestamp, 16) * 1000 || Date.now(),
      grossAil: res.grossAil,
      recoupBps: res.recoupBps,
      recoupAil: res.recoupAil,
      netAil: res.netAil,
      custTotal: res.custTotal,
      leadTotal: res.leadTotal,
      platTotal: res.platTotal,
      posCount: res.posCount,
      note: String(b.note || "").slice(0, 120)
    };
    settles.unshift(round);

    await Promise.all([
      kv.put(K_POS, JSON.stringify(positions)),
      kv.put(K_SETTLES, JSON.stringify(settles.slice(0, 300))),
      kv.put(K_ACCTS, JSON.stringify(accts)),
      kv.put("lpmatch:utx:" + unlockTx, round.id)
    ]);

    for (const addr of Object.keys(notified).slice(0, 50)) {
      try {
        await pushInbox(kv, addr, "sys", "🎉 撮合 LP 本期 442 分红已到账：+" + notified[addr].toFixed(6) + " AiLGNS，随时可在「撮合 LP」页申请领取。", "#/lpmatch");
      } catch (e) {}
    }

    return J({ ok: true, round });
  }

  if (act === "mark_paid") {
    const payoutId = String(b.payoutId || "").trim(), payTx = low(b.payTx || b.tx || "");
    if (!isTx(payTx)) return J({ ok: false, error: "缺少打款交易号" }, 400);
    if (await kv.get("lpmatch:ptx:" + payTx)) return J({ ok: false, error: "这笔打款交易号已经登记过" }, 400);

    const [positions, payouts, accts] = await Promise.all([
      kv.get(K_POS, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || []),
      loadAccts(kv)
    ]);

    const py = payoutId ? payouts.find((x) => x.id === payoutId) : null;
    const role = py ? py.role : (b.role === "leader" ? "leader" : b.role === "platform" ? "platform" : "customer");
    const to = py ? low(py.to) : low(b.to);
    if (!isAddr(to)) return J({ ok: false, error: "缺少收款钱包地址" }, 400);

    const rc = await rpc("eth_getTransactionReceipt", [payTx]).catch(() => null);
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认这笔打款交易" }, 400);

    const sentWei = sumTransfer(rc, LPMATCH.tokens.ailgns.addr, cfg.vault, to);
    if (sentWei <= 0n) return J({ ok: false, error: "回执未查到专户向 " + to.slice(0, 8) + "… 发送 AiLGNS 的记录" }, 400);
    const paidAmt = r6(toDec(sentWei, 18));

    if (role === "leader") {
      accts.leader.paid = r6(accts.leader.paid + paidAmt);
    } else if (role === "platform") {
      accts.platform.paid = r6(accts.platform.paid + paidAmt);
    } else {
      let rem = paidAmt;
      for (const p of positions) {
        if (low(p.customer) !== to || rem <= 0) continue;
        const due = r6(Math.max(0, (Number(p.earnedAil) || 0) - (Number(p.paidAil) || 0)));
        if (due <= 0) continue;
        const take = rem < due ? rem : due;
        p.paidAil = r6((Number(p.paidAil) || 0) + take);
        rem = r6(rem - take);
      }
    }

    if (py) {
      py.status = "paid";
      py.paidAt = Date.now();
      py.payTx = payTx;
      py.amtAil = paidAmt;
    } else {
      payouts.unshift({ id: "PY-" + Date.now().toString(36).toUpperCase(), role, to, amtAil: paidAmt, status: "paid", reqAt: Date.now(), paidAt: Date.now(), payTx });
    }

    await Promise.all([
      kv.put(K_POS, JSON.stringify(positions)),
      kv.put(K_PAYOUTS, JSON.stringify(payouts.slice(0, 500))),
      kv.put(K_ACCTS, JSON.stringify(accts)),
      kv.put("lpmatch:ptx:" + payTx, payTx)
    ]);

    try {
      await pushInbox(kv, to, "sys", "💰 你的撮合 LP 收益 " + paidAmt.toFixed(6) + " AiLGNS 已链上打款至钱包，可在账本查看记录。", "#/lpmatch");
    } catch (e) {}

    return J({ ok: true, paidAmt });
  }

  if (act === "mark_exited") {
    const posId = String(b.posId || "").trim();
    const returnTokBTx = low(b.returnTokBTx || b.tx || "");
    const exitTx = low(b.exitTx || "");
    if (!posId || !isTx(returnTokBTx)) return J({ ok: false, error: "缺少仓位编号或本金返还交易号" }, 400);
    if (await kv.get("lpmatch:etx:" + returnTokBTx)) return J({ ok: false, error: "这笔本金返还交易号已登记过" }, 400);

    const positions = (await kv.get(K_POS, "json")) || [];
    const pos = positions.find((x) => x.id === posId);
    if (!pos) return J({ ok: false, error: "找不到这个仓位" }, 404);
    if (pos.status === "exited" || pos.status === "refunded") return J({ ok: false, error: "该仓位已经结清" }, 400);

    const tok = LPMATCH.tokens[LPMATCH.pools[pos.poolId].tokB];
    const rc = await rpc("eth_getTransactionReceipt", [returnTokBTx]).catch(() => null);
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认本金返还交易" }, 400);
    const backWei = sumTransfer(rc, tok.addr, cfg.vault, pos.customer);
    if (backWei <= 0n) return J({ ok: false, error: "回执未查到专户退还 " + tok.sym + " 给客户的记录" }, 400);

    const backNum = toDec(backWei, tok.dec);
    pos.status = "exited";
    pos.exitTx = isTx(exitTx) ? exitTx : "";
    pos.returnTokBTx = returnTokBTx;
    pos.returnTokBAmt = backNum.toFixed(tok.dec === 9 ? 2 : 6).replace(/\.?0+$/, "");
    pos.returnAilAmt = b.returnAilAmt ? String(b.returnAilAmt).slice(0, 24) : "";
    pos.exitedAt = Date.now();

    await kv.put(K_POS, JSON.stringify(positions));
    await kv.put("lpmatch:etx:" + returnTokBTx, posId);

    try {
      await pushInbox(kv, pos.customer, "sys", "🔓 你的撮合 LP 仓位 " + pos.id + " 已完成撤池结清，" + pos.returnTokBAmt + " " + tok.sym + " 原币已返还至你的钱包。", "#/lpmatch");
    } catch (e) {}

    return J({ ok: true, position: pos });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}

export async function onRequestPost({ request, env }) {
  const kv = env.TEAM_KV;
  if (!kv) return J({ ok: false, error: "当前预览环境未绑定 KV 存储" }, 503);
  let b;
  try { b = await request.json(); } catch (e) { return J({ ok: false, error: "请求格式不对" }, 400); }
  if (!b || !b.action) return J({ ok: false, error: "缺少 action" }, 400);

  const cfg = await loadCfg(kv);
  if (b.action === "join") return handleJoin(kv, cfg, b);
  if (b.action === "request_claim") return handleRequestClaim(env, kv, cfg, b);
  if (b.action === "request_exit") return handleRequestExit(env, kv, b);
  return handleAdmin(env, kv, cfg, b, request.headers.get("x-key") || "");
}
