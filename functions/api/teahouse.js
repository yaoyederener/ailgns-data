// 🎉 随机派对 API（单写者强一致架构 · 隐藏内测接口，前台菜单不露出）
// 架构说明（Cloudflare Pages Functions + TEAM_KV，无 Durable Object 绑定）：
//   - 权威账本唯一存在于服务器单实例 flock 锁定的 ACID SQLite（party_bot.py），KV 键 tea:snap:v1 仅作可重建的只读展示缓存；
//     守护进程串行同步推送快照，绝不把 KV 当作资金账本或发奖依据。
//   - GET /api/teahouse 与 POST enter 为 100% 纯只读（零 KV 写入）。
//   - 管理写入路径（admin_cfg / bot_sync）严格区分 KV 读异常（返回 503 拒绝 fail-open）与键不存在；
//     全量管理口令仅接受请求头 x-key 常数时间 SHA-256 比对，禁止 BACKUP_KEY 与 body 口令。

import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { pushInbox } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { getRefundBlockInfo } from "../../lib/flagged.js";
import {
  TEAHOUSE,
  round2,
  round4,
  toBigIntSafe,
  weiToNum,
  currentRoundId,
  drawAtMs,
  sha256Hex
} from "../../lib/teahouse.js";

const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const K_CFG = "tea:cfg:v1";
const K_SNAP = "tea:snap:v1";
const K_NOTIF = (id) => "tea:nf:" + id;
const ENTRY_WEI = BigInt(TEAHOUSE.entryWei);
const MAX_TX_AGE_MS = 7 * 86400e3;
const BOT_HEALTHY_MS = 300e3;

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const isTx = (s) => /^0x[0-9a-f]{64}$/.test(low(s));
const isRoundId = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const padTopic = (a) => "0x" + low(a).replace(/^0x/, "").padStart(64, "0");
const padCall = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const J = (o, s) => new Response(JSON.stringify(o), {
  status: s || 200,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});

async function timingSafeEq(a, b) {
  if (!a || !b) return false;
  const ha = await sha256Hex(String(a));
  const hb = await sha256Hex(String(b));
  let diff = ha.length ^ hb.length;
  for (let i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

async function isAdminKey(env, hdrKey) {
  return !!(hdrKey && env && env.FEEDBACK_KEY && await timingSafeEq(hdrKey, env.FEEDBACK_KEY));
}

async function isBotKey(env, hdrKey) {
  if (!hdrKey || !env) return false;
  if (env.PARTY_BOT_KEY) return timingSafeEq(hdrKey, env.PARTY_BOT_KEY);
  return !!(env.FEEDBACK_KEY && await timingSafeEq(hdrKey, env.FEEDBACK_KEY));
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
      if (j.error) throw new Error(j.error.message || "rpc error");
      return j.result;
    } catch (e) { err = e; }
  }
  throw err;
}

async function getAilgnsPriceInfo(kv) {
  try {
    if (kv) {
      const snap = await kv.get("kc:1m:v2", "json").catch(() => null);
      if (snap && Number(snap.cur) > 10 && Number(snap.cur) < 1e6) {
        return { px: round2(Number(snap.cur)), src: "kc" };
      }
    }
  } catch (e) {}
  try {
    const [bDai, bAil] = await Promise.all([
      rpc("eth_call", [{ to: TEAHOUSE.dai, data: "0x70a08231" + padCall(TEAHOUSE.ailDaiPool) }, "latest"]),
      rpc("eth_call", [{ to: TEAHOUSE.ailgns, data: "0x70a08231" + padCall(TEAHOUSE.ailDaiPool) }, "latest"])
    ]);
    const u = Number(toBigIntSafe(bDai)) / 1e18;
    const a = Number(toBigIntSafe(bAil)) / 1e18;
    if (u > 0 && a > 0) return { px: round2(u / a), src: "pool" };
  } catch (e) {}
  return { px: 0, src: "none" };
}

async function getWalletBalances(addr) {
  if (!isAddr(addr)) return { dai: null, ailgns: null };
  try {
    const [dHex, aHex] = await Promise.all([
      rpc("eth_call", [{ to: TEAHOUSE.dai, data: "0x70a08231" + padCall(addr) }, "latest"]),
      rpc("eth_call", [{ to: TEAHOUSE.ailgns, data: "0x70a08231" + padCall(addr) }, "latest"])
    ]);
    return { dai: weiToNum(toBigIntSafe(dHex), 2), ailgns: weiToNum(toBigIntSafe(aHex), 4) };
  } catch (e) {
    return { dai: null, ailgns: null };
  }
}

function normalizeCfg(saved) {
  return {
    poolAddr: isAddr(saved && saved.poolAddr) ? low(saved.poolAddr) : "",
    poolDomain: String((saved && saved.poolDomain) || "").trim().toLowerCase(),
    communityAddr: isAddr(saved && saved.communityAddr) ? low(saved.communityAddr) : "",
    communityDomain: String((saved && saved.communityDomain) || "").trim().toLowerCase(),
    cfgVersion: Number((saved && saved.cfgVersion) || 0),
    addrVersion: Number((saved && saved.addrVersion) || 1),
    autoDraw: saved ? saved.autoDraw !== false : true,
    rolloverRetain: saved ? saved.rolloverRetain !== false : true,
    paused: !!(saved && saved.paused),
    notice: String((saved && saved.notice) || "").trim().slice(0, 240),
    updatedAt: Number((saved && saved.updatedAt) || 0)
  };
}

// 写路径严格读取配置：不吞 KV 异常，区分“键不存在(null)”与“存储故障(throw)”
async function loadCfgStrict(kv) {
  const saved = await kv.get(K_CFG, "json");
  return { exists: saved !== null, cfg: normalizeCfg(saved) };
}

async function loadCfgReadOnly(kv) {
  const saved = kv ? await kv.get(K_CFG, "json").catch(() => null) : null;
  return normalizeCfg(saved);
}

function defaultRoundView(id, now) {
  const da = drawAtMs(id);
  return {
    id, drawAt: da, msLeft: Math.max(0, da - now), status: "open",
    pool: { rolloverDai: 0, communityDai: 0, memberDai: 0, totalDai: 0, prizeDai: 0, retainDai: 0, estAilgns: 0, totalTickets: 0, uniquePlayers: 0 },
    injections: [], entries: [], playerStats: {}, txIndex: {},
    winner: "", winTicket: 0, prizeDai: 0, estAilgns: 0, paidAilgns: 0, payoutTx: ""
  };
}

function isBotAlignedAndHealthy(cfg, snap, now) {
  const hbAt = Number((snap && (snap.heartbeatAt || snap.syncedAt)) || 0);
  return !!(
    cfg.poolAddr && cfg.communityAddr && cfg.poolAddr !== cfg.communityAddr &&
    snap && hbAt > 0 && (now - hbAt) < BOT_HEALTHY_MS &&
    low(snap.poolAddr) === cfg.poolAddr && low(snap.communityAddr) === cfg.communityAddr &&
    Number(snap.addrVersion || 0) === Number(cfg.addrVersion || 1)
  );
}

async function isFlaggedAddr(addr) {
  const info = await Promise.resolve(getRefundBlockInfo(addr));
  return (info && info.blocked) ? (info.reason || "flagged") : "";
}

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const kv = env.TEAM_KV;
  const userAddr = low(u.searchParams.get("a") || "");
  const queryRound = String(u.searchParams.get("round") || "");
  const now = Date.now();
  const curId = currentRoundId(now);

  const [cfg, snap, pxInfo] = await Promise.all([
    loadCfgReadOnly(kv),
    kv ? kv.get(K_SNAP, "json").catch(() => null) : null,
    getAilgnsPriceInfo(kv)
  ]);
  const ailPx = pxInfo.px;

  const [entryBal, commBal] = await Promise.all([
    getWalletBalances(cfg.poolAddr),
    getWalletBalances(cfg.communityAddr)
  ]);

  const onChainBal = {
    dai: entryBal.dai, ailgns: entryBal.ailgns,
    entry: entryBal, community: commBal,
    totalDai: (entryBal.dai != null && commBal.dai != null) ? round2(entryBal.dai + commBal.dai) : null,
    totalAilgns: (entryBal.ailgns != null && commBal.ailgns != null) ? round4(entryBal.ailgns + commBal.ailgns) : null
  };

  let roundView = null;
  if (snap && snap.roundsById && isRoundId(queryRound) && snap.roundsById[queryRound]) {
    roundView = Object.assign({}, snap.roundsById[queryRound]);
  } else if (snap && snap.round && (!isRoundId(queryRound) || snap.round.id === queryRound)) {
    roundView = Object.assign({}, snap.round);
  }
  if (!roundView) roundView = defaultRoundView(isRoundId(queryRound) ? queryRound : curId, now);

  roundView.msLeft = Math.max(0, Number(roundView.drawAt || drawAtMs(roundView.id)) - now);
  if (roundView.pool && ailPx > 0 && roundView.status === "open") {
    roundView.pool = Object.assign({}, roundView.pool, {
      estAilgns: round4((Number(roundView.pool.prizeDai) || 0) / ailPx)
    });
  }

  const entries = Array.isArray(roundView.entries) ? roundView.entries : [];
  const pool = roundView.pool || {};
  const pStats = (roundView.playerStats && typeof roundView.playerStats === "object") ? roundView.playerStats : null;
  const myEntries = isAddr(userAddr) ? entries.filter((x) => x && low(x.a) === userAddr) : [];
  const myStat = (isAddr(userAddr) && pStats && pStats[userAddr]) ? pStats[userAddr] : null;
  const myTickets = myStat ? Number(myStat.tickets) || 0 : myEntries.reduce((s, x) => s + (Number(x.tickets) || 0), 0);
  const myDai = myStat ? round2(myStat.dai) : round2(myEntries.reduce((s, x) => s + (Number(x.dai) || 0), 0));
  const myChancePct = (Number(pool.totalTickets) || 0) > 0 ? round2((myTickets / Number(pool.totalTickets)) * 100) : 0;

  const botHealthy = isBotAlignedAndHealthy(cfg, snap, now);
  const publicRound = Object.assign({}, roundView);
  delete publicRound.playerStats;
  delete publicRound.txIndex;

  return J({
    ok: true,
    now,
    rules: {
      entryDai: TEAHOUSE.entryDai,
      maxBatchTickets: TEAHOUSE.uiMaxBatchTickets,
      prizePct: Math.round(TEAHOUSE.prizeBps / 100),
      retainPct: Math.round(TEAHOUSE.retainBps / 100),
      drawHourBjt: TEAHOUSE.drawHourBjt,
      seedAheadBlocks: TEAHOUSE.seedAheadBlocks,
      dai: TEAHOUSE.dai,
      ailgns: TEAHOUSE.ailgns
    },
    cfg: {
      open: botHealthy && !cfg.paused,
      poolAddr: cfg.poolAddr,
      poolDomain: cfg.poolDomain,
      communityAddr: cfg.communityAddr,
      communityDomain: cfg.communityDomain,
      cfgVersion: cfg.cfgVersion,
      addrVersion: cfg.addrVersion,
      autoDraw: cfg.autoDraw,
      rolloverRetain: cfg.rolloverRetain,
      paused: cfg.paused,
      notice: cfg.notice
    },
    ailPx,
    ailPxSrc: pxInfo.src,
    onChainBal,
    bot: snap ? {
      seq: Number(snap.seq) || 0,
      snapHash: String(snap.snapHash || ""),
      syncedAt: Number(snap.syncedAt) || 0,
      heartbeatAt: Number(snap.heartbeatAt || snap.syncedAt) || 0,
      lastScannedBlock: Number(snap.lastScannedBlock) || 0,
      healthy: botHealthy
    } : { seq: 0, snapHash: "", syncedAt: 0, heartbeatAt: 0, lastScannedBlock: 0, healthy: false },
    round: publicRound,
    pendingDraw: (snap && snap.pendingDraw) || null,
    me: isAddr(userAddr) ? { a: userAddr, tickets: myTickets, dai: myDai, chancePct: myChancePct, entries: myEntries } : null,
    history: (snap && Array.isArray(snap.history) ? snap.history : []).slice(0, 30)
  });
}

export async function onRequestPost({ request, env }) {
  const kv = env.TEAM_KV;
  if (!kv) return J({ ok: false, error: "KV 未就绪" }, 503);
  let b = {};
  try { b = await request.json(); } catch (e) { return J({ ok: false, error: "请求格式错误" }, 400); }
  const action = String(b.action || "");
  const hdrKey = request.headers.get("x-key") || "";

  // ── 1. 用户 5 DAI 参与链上只读核验（零 KV 写入） ──
  if (action === "enter") {
    let cfg, snap;
    try {
      const res = await Promise.all([loadCfgStrict(kv), kv.get(K_SNAP, "json")]);
      cfg = res[0].cfg;
      snap = res[1];
    } catch (e) {
      return J({ ok: false, error: "存储暂不可用，请稍后重试" }, 503);
    }
    if (!cfg.poolAddr || !cfg.communityAddr) {
      return J({ ok: false, error: "随机派对双托管奖池专户尚未完整绑定，当前仅限预览" }, 503);
    }
    if (cfg.paused) return J({ ok: false, error: "当前奖池已暂停新参与，请留意派对公告" }, 503);
    if (!isBotAlignedAndHealthy(cfg, snap, Date.now())) {
      return J({ ok: false, error: "自动记账守护正在同步中，请 10 秒后再试" }, 503);
    }
    const a = low(b.a), tx = low(b.tx);
    if (!isAddr(a) || !isTx(tx)) return J({ ok: false, error: "缺少钱包地址或交易哈希" }, 400);
    if (a === cfg.poolAddr || a === cfg.communityAddr) {
      return J({ ok: false, error: "奖池托管内部互转不计入参与奖券" }, 400);
    }

    if (await isFlaggedAddr(a)) {
      return J({ ok: false, error: "安全拦截：该地址在平台风险/被盗名单中，禁止参与奖池（请换用安全钱包）" }, 403);
    }

    const txKey = tx + ":" + a;
    if (snap) {
      const searchRounds = [];
      if (snap.round) searchRounds.push(snap.round);
      if (snap.roundsById && typeof snap.roundsById === "object") {
        Object.keys(snap.roundsById).forEach(function (k) {
          if (snap.roundsById[k] && (!snap.round || snap.roundsById[k].id !== snap.round.id)) {
            searchRounds.push(snap.roundsById[k]);
          }
        });
      }
      for (let i = 0; i < searchRounds.length; i++) {
        const sr = searchRounds[i];
        if (sr.txIndex && sr.txIndex[txKey]) {
          return J({ ok: true, synced: true, entry: sr.txIndex[txKey], roundId: sr.id });
        }
        if (Array.isArray(sr.entries)) {
          const hit = sr.entries.find((e) => e && low(e.tx) === tx && low(e.a) === a);
          if (hit) return J({ ok: true, synced: true, entry: hit, roundId: sr.id });
        }
      }
    }

    let rc = null, blk = null;
    try {
      rc = await rpc("eth_getTransactionReceipt", [tx]);
      if (rc && rc.blockNumber) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
    } catch (e) {
      return J({ ok: false, error: "链上节点繁忙，请 5 秒后重试（不会重复扣款）" }, 502);
    }
    if (!rc || parseInt(rc.status || "0x0", 16) !== 1 || !blk) {
      return J({ ok: false, error: "该笔 5 DAI 转账尚未上链确认，请几秒后重试" }, 400);
    }

    const txMs = parseInt(blk.timestamp || "0x0", 16) * 1000;
    if (!txMs || txMs < Date.now() - MAX_TX_AGE_MS) {
      return J({ ok: false, error: "该笔交易时间超过 7 天有效期，不能重复核验" }, 400);
    }

    let paidWei = 0n;
    const fromTopic = padTopic(a), toTopic = padTopic(cfg.poolAddr);
    for (const lg of rc.logs || []) {
      if (low(lg.address) === TEAHOUSE.dai && lg.topics && low(lg.topics[0]) === T_XFER && low(lg.topics[1]) === fromTopic && low(lg.topics[2]) === toTopic) {
        paidWei += toBigIntSafe(lg.data);
      }
    }
    const tickets = Number(paidWei / ENTRY_WEI);
    if (tickets < 1) {
      return J({ ok: false, error: "未在该笔交易中查到转入随机派对参与者奖池的至少 " + TEAHOUSE.entryDai + " DAI" }, 400);
    }

    return J({ ok: true, synced: false, pendingSync: true, roundId: currentRoundId(txMs), dai: weiToNum(paidWei, 2), tickets, tx });
  }

  // ── 2. 守护进程批量查黑名单（严格上限 200） ──
  if (action === "check_flagged") {
    if (!(await isBotKey(env, hdrKey))) return J({ ok: false, error: "守护口令不对" }, 403);
    if (!Array.isArray(b.addrs)) return J({ ok: false, error: "addrs 须为数组" }, 400);
    if (b.addrs.length > 200) return J({ ok: false, error: "单批最多查询 200 个地址，请分批请求" }, 400);
    const blocked = {};
    for (let i = 0; i < b.addrs.length; i++) {
      const addr = low(b.addrs[i]);
      if (!isAddr(addr)) continue;
      const reason = await isFlaggedAddr(addr);
      if (reason) blocked[addr] = reason;
    }
    return J({ ok: true, blocked });
  }

  // ── 3. 单写者推送只读展示缓存快照（严格校验配置与单调版本；同 seq 同摘要幂等返回不覆写 KV） ──
  if (action === "bot_sync") {
    if (!(await isBotKey(env, hdrKey))) return J({ ok: false, error: "守护口令不对" }, 403);
    const seq = Number(b.seq);
    const snapshot = b.snapshot;
    if (!Number.isSafeInteger(seq) || seq <= 0 || !snapshot || typeof snapshot !== "object") {
      return J({ ok: false, error: "快照参数格式错误" }, 400);
    }

    let cfgState, curSnap;
    try {
      const res = await Promise.all([loadCfgStrict(kv), kv.get(K_SNAP, "json")]);
      cfgState = res[0];
      curSnap = res[1];
    } catch (e) {
      return J({ ok: false, error: "KV 读取异常，拒绝写入快照" }, 503);
    }
    const cfg = cfgState.cfg;
    if (!cfg.poolAddr || !cfg.communityAddr) {
      return J({ ok: false, error: "站点双托管专户尚未完整配置" }, 409);
    }
    if (low(snapshot.poolAddr) !== cfg.poolAddr || low(snapshot.communityAddr) !== cfg.communityAddr) {
      return J({ ok: false, error: "快照托管地址与当前配置不一致" }, 409);
    }
    if (Number(snapshot.addrVersion) !== Number(cfg.addrVersion)) {
      return J({ ok: false, error: "快照地址版本与当前配置不一致" }, 409);
    }

    const coreObj = {
      lastScannedBlock: Number(snapshot.lastScannedBlock) || 0,
      poolAddr: low(snapshot.poolAddr || ""),
      communityAddr: low(snapshot.communityAddr || ""),
      addrVersion: Number(snapshot.addrVersion),
      round: snapshot.round || null,
      pendingDraw: snapshot.pendingDraw || null,
      history: Array.isArray(snapshot.history) ? snapshot.history.slice(0, 30) : [],
      roundsById: (snapshot.roundsById && typeof snapshot.roundsById === "object") ? snapshot.roundsById : {}
    };
    const snapHash = await sha256Hex(JSON.stringify(coreObj));

    let shouldWriteSnap = true;
    if (curSnap) {
      const curSeq = Number(curSnap.seq) || 0;
      if (seq < curSeq) return J({ ok: false, error: "快照版本号过旧，已拒绝乱序覆盖" }, 409);
      if (seq === curSeq) {
        const curHash = curSnap.snapHash || await sha256Hex(JSON.stringify({
          lastScannedBlock: Number(curSnap.lastScannedBlock) || 0,
          poolAddr: low(curSnap.poolAddr || ""),
          communityAddr: low(curSnap.communityAddr || ""),
          addrVersion: Number(curSnap.addrVersion || 0),
          round: curSnap.round || null,
          pendingDraw: curSnap.pendingDraw || null,
          history: Array.isArray(curSnap.history) ? curSnap.history.slice(0, 30) : [],
          roundsById: (curSnap.roundsById && typeof curSnap.roundsById === "object") ? curSnap.roundsById : {}
        }));
        if (curHash !== snapHash) {
          return J({ ok: false, error: "相同版本号的快照内容不一致，已拒绝覆盖" }, 409);
        }
        // 同 seq 同摘要幂等重试：不再覆写 KV，也不刷新 syncedAt
        shouldWriteSnap = false;
      }
    }

    if (shouldWriteSnap) {
      const now = Date.now();
      const cleanSnap = Object.assign({ seq, snapHash, syncedAt: now, heartbeatAt: now }, coreObj);
      await kv.put(K_SNAP, JSON.stringify(cleanSnap));
    }

    // 分渠道可靠投递通知：仅在存在有效渠道且状态持久化成功后才计入 deliveredIds
    const notifs = Array.isArray(b.notifications) ? b.notifications.slice(0, 10) : [];
    const deliveredIds = [];
    for (let i = 0; i < notifs.length; i++) {
      const nf = notifs[i];
      if (!nf || typeof nf.id !== "string" || !nf.id || nf.id.length > 64) continue;
      const needInbox = isAddr(nf.winner) && typeof nf.inboxMsg === "string" && nf.inboxMsg.trim().length > 0;
      const needOwner = typeof nf.ownerMsg === "string" && nf.ownerMsg.trim().length > 0;
      if (!needInbox && !needOwner) continue;

      let st;
      try {
        st = (await kv.get(K_NOTIF(nf.id), "json")) || { inbox: false, owner: false };
      } catch (e) {
        continue; // 读状态失败不盲发、不标记完成，留给下轮重试
      }

      let changed = false;
      if (needInbox && !st.inbox) {
        try {
          await pushInbox(kv, low(nf.winner), "sys", nf.inboxMsg.trim().slice(0, 400), "#/party");
          st.inbox = true;
          changed = true;
        } catch (e) {}
      }
      if (needOwner && !st.owner) {
        try {
          await alertOwner(kv, nf.ownerMsg.trim().slice(0, 400));
          st.owner = true;
          changed = true;
        } catch (e) {}
      }
      if (changed) {
        try {
          await kv.put(K_NOTIF(nf.id), JSON.stringify(st), { expirationTtl: 30 * 86400 });
        } catch (e) {
          continue; // 持久化失败不标 deliveredIds
        }
      }
      if ((!needInbox || st.inbox) && (!needOwner || st.owner)) {
        deliveredIds.push(nf.id);
      }
    }

    return J({ ok: true, seq, snapHash, idempotent: !shouldWriteSnap, deliveredIds });
  }

  // ── 4. 站长后台配置（严格不吞 KV 读错；严格布尔类型校验；每次修改递增 cfgVersion） ──
  if (action === "admin_cfg") {
    if (!(await isAdminKey(env, hdrKey))) return J({ ok: false, error: "管理口令不对" }, 403);
    let cfgState;
    try {
      cfgState = await loadCfgStrict(kv);
    } catch (e) {
      return J({ ok: false, error: "配置存储读取异常，已拒绝覆盖写入（防 fail-open）" }, 503);
    }
    const cfg = cfgState.cfg;
    if (cfgState.exists && Object.prototype.hasOwnProperty.call(b, "expectVersion") && Number(b.expectVersion) !== cfg.cfgVersion) {
      return J({ ok: false, error: "配置版本已过期，请刷新页面后重试" }, 409);
    }

    const hasBool = (k) => Object.prototype.hasOwnProperty.call(b, k);
    for (const bk of ["autoDraw", "rolloverRetain", "paused"]) {
      if (hasBool(bk) && typeof b[bk] !== "boolean") {
        return J({ ok: false, error: "布尔配置字段 " + bk + " 必须为 boolean 类型" }, 400);
      }
    }

    const poolAddr = Object.prototype.hasOwnProperty.call(b, "poolAddr") ? low(b.poolAddr) : cfg.poolAddr;
    const communityAddr = Object.prototype.hasOwnProperty.call(b, "communityAddr") ? low(b.communityAddr) : cfg.communityAddr;
    if (!isAddr(poolAddr) || !isAddr(communityAddr)) {
      return J({ ok: false, error: "必须同时配置有效的参与者奖池与社区注入两个 0x 托管地址" }, 400);
    }
    if (poolAddr === communityAddr) {
      return J({ ok: false, error: "参与者奖池钱包与社区注入钱包必须是两个不同的地址" }, 400);
    }
    const addrChanged = (cfg.poolAddr && poolAddr !== cfg.poolAddr) || (cfg.communityAddr && communityAddr !== cfg.communityAddr);
    if (addrChanged && b.confirmAddrChange !== true) {
      return J({ ok: false, error: "变更已绑定托管地址须先完成旧专户结清，并显式传入布尔值 confirmAddrChange:true" }, 409);
    }

    const nextCfg = {
      poolAddr,
      poolDomain: Object.prototype.hasOwnProperty.call(b, "poolDomain") ? String(b.poolDomain || "").trim().toLowerCase().slice(0, 48) : cfg.poolDomain,
      communityAddr,
      communityDomain: Object.prototype.hasOwnProperty.call(b, "communityDomain") ? String(b.communityDomain || "").trim().toLowerCase().slice(0, 48) : cfg.communityDomain,
      cfgVersion: cfg.cfgVersion + 1,
      addrVersion: addrChanged ? (cfg.addrVersion + 1) : (cfg.addrVersion || 1),
      autoDraw: hasBool("autoDraw") ? b.autoDraw : cfg.autoDraw,
      rolloverRetain: hasBool("rolloverRetain") ? b.rolloverRetain : cfg.rolloverRetain,
      paused: hasBool("paused") ? b.paused : cfg.paused,
      notice: Object.prototype.hasOwnProperty.call(b, "notice") ? String(b.notice || "").trim().slice(0, 240) : cfg.notice,
      updatedAt: Date.now()
    };
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    return J({ ok: true, cfg: nextCfg });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}
