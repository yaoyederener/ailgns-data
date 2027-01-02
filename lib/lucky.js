// 🎲 AiLGNS 统一奖池「幸运随机空投」D1 强一致状态机、风控核验与链上发奖核销引擎
import { rpc } from "./oracle.js";
import { pushInbox, OWNER } from "./inbox.js";
import { alertOwner } from "./alert.js";
import { sendDebox } from "./debox.js";
import { isStolen } from "./stolen.js";
import { getRefundBlockInfo } from "./flagged.js";
import { sha256Hex } from "./invitereview.js";
import {
  LUCKY_POOL, CANONICAL_ORIGIN, FALLBACK_ORIGIN, KOI_RATIO, IMG_RE, OWN_ADDRS,
  NEED_AILGNS_JOIN_ERR, NEED_AILGNS_CLAIM_ERR,
  isAddr, lc, cents, sh, pid, pidOf, bjTime, parseBlockNum, luckyTag, sha256ImageDataUrl,
  joinSignText, appSignText, claimSignText, computeWeight, planPrizeTiers, drawLuckyWinners,
  normalizeAiVerdict, aiReviewDeboxPost, fetchInternalJson, loadGenesisHolders, loadAilgnsHoldersAndGenesis,
  loadRecentOtcSet, loadLpMatchSet, readMemberAndOtc, deduplicatePrimaryMap,
  ailgnsPrimaryOf, ailgnsPrimaryBatch, verifyAilgnsOwnersBatch, strictAilgnsPrimaryBatch,
} from "./lucky-data.js";

export {
  LUCKY_POOL, CANONICAL_ORIGIN, FALLBACK_ORIGIN, KOI_RATIO, IMG_RE, OWN_ADDRS,
  NEED_AILGNS_JOIN_ERR, NEED_AILGNS_CLAIM_ERR,
  isAddr, lc, cents, sh, pid, pidOf, bjTime, parseBlockNum, luckyTag, sha256ImageDataUrl,
  joinSignText, appSignText, claimSignText, computeWeight, planPrizeTiers, drawLuckyWinners,
  normalizeAiVerdict, aiReviewDeboxPost, loadGenesisHolders, loadAilgnsHoldersAndGenesis, loadRecentOtcSet,
  loadLpMatchSet, readMemberAndOtc, deduplicatePrimaryMap,
  ailgnsPrimaryOf, ailgnsPrimaryBatch, verifyAilgnsOwnersBatch, strictAilgnsPrimaryBatch,
};

export const DAI_TOKEN = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14"; // Anubis DAI（ERC-20 与原生 Gas 同余额镜像）
export const AIL_TOKEN = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
export const AIL_PAIR = "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0"; // token0=AiLGNS, token1=DAI
export const MIN_PAYOUT_VAL_BPS = 6000n; // 60%（0.95*0.99/1.5≈62.7%），BigInt 交叉相乘零精度损失
export const GAS_KEEP = 2;
export const DEFAULT_CFG = { autoDraw: false, minDraw: 200, minManual: 20, cooldownH: 24, minParticipants: 5 };
export const AUTO_APPROVE_MAX_DAI = 30;
export const CLOSE_WAIT_MS = 60e3;
export const SEED_AHEAD = 30;
export const SEED_CONF = 3;
export const CLAIM_DAYS = 3;
export const CLAIM_MS = CLAIM_DAYS * 86400e3;
export const GRACE_MS = 120e3;
export const CLAIM_LEASE_MS = 90e3;
export const DRAW_MUTEX_MS = 300e3;
export const STUCK_MS = 30 * 60e3;
export const RV_REMIND_MS = 48 * 3600e3;
export const OK_REMIND_MS = 24 * 3600e3;
export const AI_MAX_TRIES = 3;
export const IMG_MIN = 4000;
export const IMG_MAX = 1200000;

export const K_CFG = "lk:cfg";
export const K_ROUND = "lk:round";
export const K_DRAW = (r) => "lk:draw:" + r;
export const K_SNAP = (r) => "lk:snap:" + r;
export const K_SNAPH = (h) => "lk:snaph:" + h;
export const K_REG = (a) => "lk:reg:" + a;
export const K_APP = (a) => "lk:app:" + a;
export const K_WIN = (r, a) => "lk:w:" + r + ":" + a;
export const K_WIMG = (r, a) => "lk:wi:" + r + ":" + a + ":0";
export const K_PAYCUR = "lk:paycur";

export const ST_CN = {
  staging: "开奖发布中", up: "待发 DeBox 领奖", checking: "AI 审图中", bad: "未通过，可重传",
  rv: "待站长复核", ok: "已通过，等自动发币", lock: "自动买币发放中", paid: "已发放 AiLGNS", gone: "已过期作废滚回奖池",
};

const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

// ── D1 强一致原子表（首次部署建表；表名专属 lucky_* 不与旧表冲突）────────────
const schemaByDb = new WeakMap();
export async function ensureLuckySchema(db) {
  if (!db) return false;
  let p = schemaByDb.get(db);
  if (!p) {
    p = (async () => {
      await db.batch([
        db.prepare(
          "CREATE TABLE IF NOT EXISTS lucky_wins (" +
          "pid TEXT PRIMARY KEY, r INTEGER NOT NULL, a TEXT NOT NULL, tier TEXT NOT NULL, rank INTEGER NOT NULL DEFAULT 0, " +
          "dai REAL NOT NULL, st TEXT NOT NULL DEFAULT 'up', due INTEGER NOT NULL, last_sig_at INTEGER NOT NULL DEFAULT 0, " +
          "claim_nonce TEXT NOT NULL DEFAULT '', claim_exp INTEGER NOT NULL DEFAULT 0, lock_id TEXT NOT NULL DEFAULT '', " +
          "lock_at INTEGER NOT NULL DEFAULT 0, tx_hash TEXT NOT NULL DEFAULT '', ail REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)"
        ),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_lw_a ON lucky_wins(a, r)"),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_lw_st ON lucky_wins(st, r, a)"),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS lucky_rounds (" +
          "r INTEGER PRIMARY KEY, st TEXT NOT NULL, snap_hash TEXT NOT NULL, seed_block INTEGER NOT NULL, " +
          "seed TEXT NOT NULL DEFAULT '', seed_mix TEXT NOT NULL DEFAULT '', budget REAL NOT NULL DEFAULT 0, " +
          "alloc_total REAL NOT NULL DEFAULT 0, draw_at INTEGER NOT NULL DEFAULT 0, due_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)"
        ),
        db.prepare("CREATE TABLE IF NOT EXISTS lucky_imghash (img_hash TEXT PRIMARY KEY, pid TEXT NOT NULL, created_at INTEGER NOT NULL)"),
        db.prepare("CREATE TABLE IF NOT EXISTS lucky_refs (referee TEXT PRIMARY KEY, referrer TEXT NOT NULL, primary_domain TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)"),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_lref_r ON lucky_refs(referrer)"),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_lref_dom ON lucky_refs(primary_domain)"),
        db.prepare("CREATE TABLE IF NOT EXISTS lucky_mutex (name TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL)"),
      ]);
      return true;
    })().catch((e) => { schemaByDb.delete(db); throw e; });
    schemaByDb.set(db, p);
  }
  return p;
}

export async function acquireMutex(db, name, owner, leaseMs, now) {
  await ensureLuckySchema(db);
  const res = await db
    .prepare("INSERT INTO lucky_mutex (name, owner, expires_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at WHERE lucky_mutex.expires_at <= ?")
    .bind(name, owner, now + leaseMs, now).run();
  return !!(res && res.meta && Number(res.meta.changes) === 1);
}
export async function renewMutex(db, name, owner, leaseMs) {
  const now = Date.now();
  const res = await db.prepare("UPDATE lucky_mutex SET expires_at = ? WHERE name = ? AND owner = ? AND expires_at > ?").bind(now + leaseMs, name, owner, now).run();
  return !!(res && res.meta && Number(res.meta.changes) === 1);
}
export async function releaseMutex(db, name, owner) {
  try { await db.prepare("DELETE FROM lucky_mutex WHERE name = ? AND owner = ?").bind(name, owner).run(); } catch (e) {}
}

// ── 安全风控：黑名单 + 已报失被盗冻结（2026-12-24 全面放行 EIP-7702 智能钱包，不再按 7702 合约自动拦奖；黑名单 KV 不可读时仍 fail-closed）──
export async function checkRecipientSafe(kv, addr) {
  const a = lc(addr);
  if (!isAddr(a) || OWN_ADDRS.has(a)) return { ok: false, transient: false, reason: "官方/无效地址不可参与或领奖" };
  let dynBl = null;
  try { dynBl = await kv.get("lpmatch:blacklist", "json"); }
  catch (e) { return { ok: false, transient: true, reason: "安全黑名单暂不可读，请稍后重试" }; }
  const blk = getRefundBlockInfo(a, dynBl);
  if (blk) return { ok: false, transient: false, reason: "钱包处于风控/防盗冻结名单：" + (blk.reason || "受限地址") };
  return { ok: true, transient: false, reason: "" };
}

// ── 链上发奖回执与实时价值实核（优先读回执区块储备防事后行情波动，BigInt 交叉相乘比较）──
export async function readAilPairReserves(blockTag, rpcFn) {
  const call = rpcFn || rpc;
  const tags = blockTag && /^0x[0-9a-fA-F]+$/.test(blockTag) ? [blockTag, "latest"] : ["latest"];
  for (const tag of tags) {
    try {
      const raw = await call("eth_call", [{ to: AIL_PAIR, data: "0x0902f1ac" }, tag]);
      if (typeof raw === "string" && raw.length >= 130 && /^0x[0-9a-fA-F]+$/.test(raw)) {
        const rAil = BigInt("0x" + raw.slice(2, 66));
        const rDai = BigInt("0x" + raw.slice(66, 130));
        if (rAil > 0n && rDai > 0n) return { rAil, rDai };
      }
    } catch (e) {}
  }
  return null;
}

export async function checkAilCoversDai(ailWei, expectedDai, blockTag, rpcFn) {
  const wantCents = BigInt(Math.max(0, Math.round(Number(expectedDai || 0) * 100)));
  if (wantCents <= 0n) return { ok: true };
  const resv = await readAilPairReserves(blockTag, rpcFn);
  if (!resv) return { ok: null, err: "链上参考价暂不可读，下轮重试核验" };
  const wantDaiWei = wantCents * 10n ** 16n;
  return { ok: ailWei * resv.rDai * 10000n >= wantDaiWei * resv.rAil * MIN_PAYOUT_VAL_BPS };
}

export async function verifyLuckyPayoutTx(txHash, toAddr, winPid, expectedDai, rpcFn) {
  const call = rpcFn || rpc;
  const h = lc(txHash), to = lc(toAddr);
  if (!/^0x[0-9a-f]{64}$/.test(h) || !isAddr(to)) return { ok: false, err: "交易哈希或收款地址格式非法" };
  let rc;
  try { rc = await call("eth_getTransactionReceipt", [h]); } catch (e) { return { ok: null, err: "链上回执读取失败，请稍后重试" }; }
  if (!rc) return { ok: null, err: "链上暂未查到该笔回执，请稍后重试" };
  if (String(rc.status || "").toLowerCase() !== "0x1") return { ok: false, err: "链上交易执行失败（reverted）" };
  const wantTag = BigInt(await luckyTag(winPid));
  let matchedVal = null;
  for (const l of Array.isArray(rc.logs) ? rc.logs : []) {
    if (!l || lc(l.address) !== AIL_TOKEN || !Array.isArray(l.topics) || l.topics.length < 3 || lc(l.topics[0]) !== T_XFER) continue;
    if ("0x" + lc(l.topics[1]).slice(-40) !== LUCKY_POOL || "0x" + lc(l.topics[2]).slice(-40) !== to) continue;
    let val;
    try { val = BigInt(l.data); } catch (e) { continue; }
    if (val > 2000000000000n && val % 1000000000000n === wantTag) { matchedVal = val; break; }
  }
  if (matchedVal === null) return { ok: false, err: "回执中未匹配到统一奖池向中奖人转出且带本笔暗号的 AiLGNS 记录" };
  const matchedAil = Math.round(Number(matchedVal / 10n ** 12n)) / 1e6;

  const cov = await checkAilCoversDai(matchedVal, expectedDai, rc.blockNumber, call);
  if (cov.ok === null) return { ok: null, err: cov.err };
  if (!cov.ok) return { ok: false, partial: true, ail: matchedAil, err: "链上到账 " + matchedAil + " AiLGNS 估值低于应付 " + Number(expectedDai) + " DAI 的 60%，拒绝自动全额销账（请用后台 settle_lock 核销）" };
  return { ok: true, ail: matchedAil };
}

// 全区间链上复扫（供 unlock / force_unlock / settle_lock 共用）：必须有有效 seedBlock（fail-closed），校验无在途交易并汇总全部带暗号转出
export async function hasOnchainPayoutLog(toAddr, winPid, seedBlock, rpcFn) {
  const call = rpcFn || rpc;
  const to = lc(toAddr);
  const sBlk = Number(seedBlock);
  if (!Number.isSafeInteger(sBlk) || sBlk <= 0) return { found: null, err: "缺少期次种子区块，拒绝变更锁状态" };
  let latest, nOnHex, nPendHex;
  try {
    latest = parseBlockNum(await call("eth_blockNumber", []));
    nOnHex = await call("eth_getTransactionCount", [LUCKY_POOL, "0x" + latest.toString(16)]);
    nPendHex = await call("eth_getTransactionCount", [LUCKY_POOL, "pending"]);
  } catch (e) { return { found: null, err: "链上节点暂不可用，拒绝变更锁状态" }; }
  if (typeof nOnHex !== "string" || !/^0x[0-9a-fA-F]+$/.test(nOnHex) || typeof nPendHex !== "string" || !/^0x[0-9a-fA-F]+$/.test(nPendHex)) {
    return { found: null, err: "交易计数格式异常，暂禁止解锁" };
  }
  if (parseInt(nOnHex, 16) !== parseInt(nPendHex, 16)) return { found: null, err: "统一奖池存在在途未确认交易，暂禁止解锁" };
  if (latest < sBlk) return { found: null, err: "链上节点高度落后于期次种子区块，拒绝变更锁状态" };
  const fromBlk = Math.max(0, sBlk - 10);
  const wantTag = BigInt(await luckyTag(winPid));
  const padFrom = "0x" + "0".repeat(24) + LUCKY_POOL.slice(2);
  const padTo = "0x" + "0".repeat(24) + to.slice(2);
  let totalVal = 0n, count = 0, lastTx = "", lastBlock = "";
  for (let x = fromBlk; x <= latest; x += 5000) {
    const y = Math.min(latest, x + 4999);
    let logs;
    try { logs = await call("eth_getLogs", [{ address: AIL_TOKEN, fromBlock: "0x" + x.toString(16), toBlock: "0x" + y.toString(16), topics: [T_XFER, padFrom, padTo] }]); }
    catch (e) { return { found: null, err: "链上日志分片查询失败，拒绝变更锁状态" }; }
    if (!Array.isArray(logs)) return { found: null, err: "链上日志分片返回异常，拒绝变更锁状态" };
    for (const l of logs) {
      let val;
      try { val = BigInt(l.data); } catch (e) { return { found: null, err: "链上转账日志数值解析异常，拒绝变更锁状态" }; }
      if (val > 2000000000000n && val % 1000000000000n === wantTag) {
        totalVal += val; count++; lastTx = lc(l.transactionHash); lastBlock = l.blockNumber || "";
      }
    }
  }
  const totalAil = count > 0 ? Math.round(Number(totalVal / 10n ** 12n)) / 1e6 : 0;
  return { found: count > 0, count, totalVal, totalAil, lastTx, lastBlock };
}

// ── 存储镜像与奖池 DAI 余额核算 ─────────────────────────────────────────────
export function wNew(r, x, now, dueAt) {
  return { r, a: x.a, tier: x.tier, rank: x.rank, dai: x.dai, tickets: x.tickets, tags: x.tags || [], at: now, due: dueAt || now + CLAIM_MS, st: "up", tries: 0, errs: 0, shots: 0 };
}
export const wMeta = (w) => ({
  st: w.st, d: w.dai, tr: w.tier === "koi" ? "k" : "l", rk: w.rank || 0, t: w.due, lk: w.lock || 0,
  tx: w.tx || "", ail: w.ail || 0, dbx: String(w.dbx || "").slice(0, 40), url: String(w.postUrl || "").slice(0, 120),
  au: w.ok && w.ok.by === "ai" ? 1 : 0, y: String(w.rej || (w.ai && w.ai.why) || "").slice(0, 100),
});
export async function wPut(kv, w) { await kv.put(K_WIN(w.r, w.a), JSON.stringify(w), { metadata: wMeta(w) }); }
export const wOwed = (m) => !!m && m.st !== "paid" && m.st !== "gone";
export const wExpired = (w, now) => (w.st === "up" || w.st === "bad") && now > Number(w.due) + GRACE_MS;

export function mergeWinRow(d1Row, kvObj) {
  const base = kvObj || {};
  if (!d1Row) return kvObj || null;
  return {
    ...base, r: Number(d1Row.r), a: lc(d1Row.a), tier: d1Row.tier || base.tier || "lucky", rank: Number(d1Row.rank || base.rank || 0),
    dai: Number(d1Row.dai), st: d1Row.st, due: Number(d1Row.due), lock: Number(d1Row.lock_at || 0),
    tx: d1Row.tx_hash || base.tx || "", ail: Number(d1Row.ail || base.ail || 0), lastSigAt: Number(d1Row.last_sig_at || base.lastSigAt || 0),
  };
}
export function pubW(w) {
  return { r: w.r, tier: w.tier, rank: w.rank || 0, dai: w.dai, st: w.st, due: w.due, dbx: w.dbx || "", postUrl: w.postUrl || "", why: w.rej || (w.ai && w.ai.why) || "", aiOk: !!(w.ai && w.ai.ok), tries: w.tries || 0, tx: w.tx || "", ail: w.ail || 0 };
}

export async function poolBal(rpcFn) {
  const call = rpcFn || rpc;
  const res = await call("eth_call", [{ to: DAI_TOKEN, data: "0x70a08231" + "0".repeat(24) + LUCKY_POOL.slice(2) }, "latest"]);
  if (typeof res !== "string" || !/^0x[0-9a-fA-F]+$/.test(res)) throw new Error("DAI 余额读取异常");
  return Math.floor(Number(BigInt(res) / 10n ** 14n)) / 1e4;
}

export async function dbOwedSummary(db) {
  await ensureLuckySchema(db);
  const [owedRow, paidRow, actQ] = await Promise.all([
    db.prepare("SELECT COALESCE(SUM(dai), 0) AS owed FROM lucky_wins WHERE st NOT IN ('paid', 'gone', 'staging')").first(),
    db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(dai), 0) AS dai FROM lucky_wins WHERE st = 'paid'").first(),
    db.prepare("SELECT r, st, budget FROM lucky_rounds WHERE st IN ('commit', 'staging')").all(),
  ]);
  return {
    owed: cents(Number((owedRow && owedRow.owed) || 0)),
    paidCount: Number((paidRow && paidRow.cnt) || 0),
    paidDai: cents(Number((paidRow && paidRow.dai) || 0)),
    activeRounds: (actQ && actQ.results) || [],
  };
}

export async function readConservativePool(db, activeDraw, rpcFn) {
  const sum = await dbOwedSummary(db);
  const bal = await poolBal(rpcFn);
  return { pool: poolOf(bal, sum.owed, activeDraw, sum.activeRounds), sum };
}

export function poolOf(bal, owedOrRows, activeDraw, activeRounds) {
  let owed = 0;
  if (typeof owedOrRows === "number") owed = owedOrRows;
  else for (const x of owedOrRows || []) { if (wOwed(x.m)) owed += Number(x.m.d || 0); }
  const seenR = new Set();
  for (const ar of activeRounds || []) {
    if (ar && (ar.st === "commit" || ar.st === "staging")) { seenR.add(Number(ar.r)); owed += Number(ar.budget || 0); }
  }
  if (activeDraw && (activeDraw.st === "close" || activeDraw.st === "commit") && !seenR.has(Number(activeDraw.r))) {
    owed += Number(activeDraw.drawBudget || 0);
  }
  owed = cents(owed);
  return { a: LUCKY_POOL, bal: cents(bal), owed, avail: Math.max(0, cents(bal - owed - GAS_KEEP)) };
}

export async function getCfg(kv) {
  const raw = (await kv.get(K_CFG, "json")) || {};
  return {
    autoDraw: false, // 2027-01-03 站长定：奖池一律手动打入、纯手动开奖，彻底关闭自动开奖
    minDraw: Math.max(20, Math.min(100000, Number(raw.minDraw) || DEFAULT_CFG.minDraw)),
    minManual: Math.max(10, Math.min(10000, Number(raw.minManual) || DEFAULT_CFG.minManual)),
    cooldownH: Math.max(1, Math.min(720, Number(raw.cooldownH) || DEFAULT_CFG.cooldownH)),
    minParticipants: Math.max(1, Math.min(100, Number(raw.minParticipants) || DEFAULT_CFG.minParticipants)),
  };
}
export async function roundOf(kv) {
  const r = (await kv.get(K_ROUND, "json")) || {};
  return Number(r.no) > 0 ? Number(r.no) : 1;
}

export async function evalWallet(db, kv, a, now) {
  const al = lc(a);
  if (!isAddr(al)) return null;
  const [reg, appRec, memOtc, pri, lpSet, otcSet, dynBl, owned, refRow] = await Promise.all([
    kv.get(K_REG(al), "json").catch(() => null),
    kv.get(K_APP(al), "json").catch(() => null),
    readMemberAndOtc(kv, al),
    ailgnsPrimaryOf(al).catch(() => ({ ok: null, name: "", err: "链上 .ailgns 主域名核验暂时繁忙，请稍后再试" })),
    loadLpMatchSet(kv).catch(() => new Set()),
    loadRecentOtcSet(kv, now).catch(() => new Set()),
    kv.get("lpmatch:blacklist", "json").catch(() => null),
    fetchInternalJson("/api/name-owned?a=" + al),
    db ? ensureLuckySchema(db).then(() => db.prepare("SELECT COUNT(*) AS n FROM lucky_refs WHERE referrer = ?").bind(al).first()).catch(() => null) : Promise.resolve(null),
  ]);
  const genesisCount = owned && Array.isArray(owned.list) ? owned.list.filter((x) => Number(x.no) > 0 && !isStolen(x.id)).length : 0;
  const blocked = OWN_ADDRS.has(al) || !!getRefundBlockInfo(al, dynBl);
  const refValid = Number((refRow && refRow.n) || 0);
  const w = blocked ? computeWeight({}) : computeWeight({ genesisCount, otcRecent: otcSet.has(al), otcVol: memOtc.otcVol, vipTier: memOtc.vipTier, hasApp: !!appRec, hasLp: lpSet.has(al), hasPrimary: pri.ok === true, refValid });
  return {
    a: al, blocked, registered: !!reg, regAt: (reg && reg.at) || 0, hasApp: !!appRec,
    primary: pri.ok === true ? pri.name : pri.ok === false ? "" : null,
    primaryReason: pri.reason || "",
    primaryErr: pri.ok === null ? (pri.err || "链上 .ailgns 主域名核验暂时繁忙，请稍后再试") : "",
    refCount: refValid, weight: w,
  };
}

async function listPrefixStrict(kv, prefix, maxPages, allowTrunc) {
  const out = [];
  let cursor;
  const lim = maxPages || 40;
  for (let i = 0; i < lim; i++) {
    const p = await kv.list({ prefix, cursor });
    for (const k of p.keys) out.push(k);
    if (p.list_complete) return out;
    if (!p.cursor) {
      if (!allowTrunc) throw new Error("KV 列表 " + prefix + " 未完整且缺少游标，延后开奖");
      return out;
    }
    cursor = p.cursor;
  }
  if (!allowTrunc) throw new Error("KV 列表 " + prefix + " 超过页数上限，延后开奖防漏算");
  return out;
}

export async function listRegistered(kv, allowTrunc) {
  const keys = await listPrefixStrict(kv, "lk:reg:", 40, !!allowTrunc);
  const out = [];
  for (const k of keys) { const a = k.name.slice(7); if (isAddr(a)) out.push({ a, m: k.metadata || {} }); }
  return out;
}

export async function buildPoolSnapshot(db, kv, now, opts) {
  const o = opts || {};
  await ensureLuckySchema(db);
  const [regs, otcSet, lpSet, ailgnsState, dynBl, memKeys, giftKeys, vipInKeys, vipOutKeys, appKeys, refRows] = await Promise.all([
    listRegistered(kv, false),
    loadRecentOtcSet(kv, now),
    loadLpMatchSet(kv),
    o.loadAilgns
      ? o.loadAilgns()
      : o.loadGenesis
        ? Promise.resolve(o.loadGenesis()).then((g) => (g ? { genMap: g, ownedLabelsByAddr: null } : null))
        : loadAilgnsHoldersAndGenesis(),
    kv.get("lpmatch:blacklist", "json"),
    listPrefixStrict(kv, "mem:", 40, false),
    listPrefixStrict(kv, "giftto:", 40, false),
    listPrefixStrict(kv, "vipx:in:", 20, false),
    listPrefixStrict(kv, "vipx:out:", 20, false),
    listPrefixStrict(kv, "lk:app:", 40, false),
    db.prepare("SELECT referrer, referee FROM lucky_refs").all(),
  ]);
  if (!ailgnsState || !ailgnsState.genMap) throw new Error("创世与 .ailgns 域名持有人数据源暂不可用，延后开奖");
  const genMap = ailgnsState.genMap;
  const ownedLabelsByAddr = ailgnsState.ownedLabelsByAddr || null;

  const regMap = {};
  const vipOutSet = new Set(vipOutKeys.map((k) => lc(k.name.slice(9))).filter(isAddr));
  const vipBaseSet = new Set();
  for (const k of memKeys) { const a = lc(k.name.slice(4)); if (isAddr(a) && !vipOutSet.has(a)) vipBaseSet.add(a); }
  for (const k of giftKeys) { const a = lc(k.name.slice(7)); if (isAddr(a) && !vipOutSet.has(a)) vipBaseSet.add(a); }
  for (const k of vipInKeys) { const a = lc(k.name.slice(8)); if (isAddr(a) && !vipOutSet.has(a)) vipBaseSet.add(a); }
  const appSet = new Set(appKeys.map((k) => lc(k.name.slice(7))).filter(isAddr));

  const candSet = new Set();
  for (const r of regs) { regMap[r.a] = r.m || {}; candSet.add(r.a); }
  for (const a of otcSet) candSet.add(a);
  for (const a of lpSet) candSet.add(a);
  for (const a of vipBaseSet) candSet.add(a);
  for (const a of Object.keys(genMap)) candSet.add(a);

  const cands = [];
  for (const a of candSet) { if (!isAddr(a) || OWN_ADDRS.has(a) || getRefundBlockInfo(a, dynBl)) continue; cands.push(a); }
  cands.sort();

  // 2026-12-30 站长硬规定：全量参与抽签的钱包必须持有并绑定有效的 .ailgns 主域名（仅跳过确认既未登记又未持有任何 .ailgns 的纯无域名地址，大幅节省子请求）
  const needPri = ownedLabelsByAddr
    ? cands.filter((a) => ownedLabelsByAddr.has(a) || !!regMap[a])
    : cands.slice();
  const rawPriMap = needPri.length ? await (o.primaryBatch || ailgnsPrimaryBatch)(needPri) : {};
  for (const a of needPri) { if (!(a in rawPriMap)) throw new Error("链上 .ailgns 主域名批量核验不完整，延后开奖"); }

  // 严格过滤仅 .ailgns 后缀，并对照持有人索引复核归属与被盗名单；对索引未命中的（如刚注册<15s 或 setAddr 委托/被盗域名）统一批量链上实时复核 ownerOf & !isStolen
  const verifiedPriMap = {};
  const needOwnerCheck = [];
  for (const a of needPri) {
    const raw = String(rawPriMap[a] || "").trim();
    if (!raw || !/\.ailgns$/i.test(raw)) { verifiedPriMap[a] = ""; continue; }
    const rawLabel = raw.replace(/\.ailgns$/i, "").trim();
    const lblLow = rawLabel.toLowerCase();
    if (!rawLabel) { verifiedPriMap[a] = ""; continue; }
    if (ownedLabelsByAddr) {
      const held = ownedLabelsByAddr.get(a);
      if (held && held.has(lblLow)) {
        verifiedPriMap[a] = lblLow + ".ailgns";
      } else {
        verifiedPriMap[a] = lblLow + ".ailgns";
        needOwnerCheck.push([a, rawLabel]);
      }
    } else if (o.verifyOwnersBatch) {
      verifiedPriMap[a] = lblLow + ".ailgns";
      needOwnerCheck.push([a, rawLabel]);
    } else {
      verifiedPriMap[a] = lblLow + ".ailgns";
    }
  }
  if (needOwnerCheck.length) {
    const owMap = await (o.verifyOwnersBatch || verifyAilgnsOwnersBatch)(needOwnerCheck);
    for (const [a] of needOwnerCheck) {
      if (!(a in owMap)) throw new Error("链上 .ailgns 主域名归属复核不完整，延后开奖");
      if (!owMap[a]) verifiedPriMap[a] = "";
    }
  }
  const priMap = deduplicatePrimaryMap(verifiedPriMap);

  const baseFeatures = new Map(), liveEligibleSet = new Set();
  for (const a of cands) {
    const rm = regMap[a] || {};
    const otcRecent = otcSet.has(a), regOtcVol = Number(rm.ov || 0);
    const vipFromOtc = !vipOutSet.has(a) && (regOtcVol >= 2000 ? 2 : regOtcVol >= 200 ? 1 : 0);
    const vipActive = vipBaseSet.has(a) && !vipOutSet.has(a);
    const feat = {
      genesisCount: Number(genMap[a] || 0),
      otcRecent, otcVol: otcRecent ? regOtcVol : 0,
      vipTier: Math.max(vipActive ? Math.max(1, Math.min(2, Number(rm.vt || 1))) : 0, vipFromOtc),
      hasApp: appSet.has(a), hasLp: lpSet.has(a), hasPrimary: !!priMap[a], refValid: 0,
    };
    baseFeatures.set(a, feat);
    if (computeWeight(feat).eligible) liveEligibleSet.add(a);
  }

  const liveRefCount = {}, seenRefPair = new Set();
  for (const row of (refRows && refRows.results) || []) {
    const rr = lc(row.referrer), re = lc(row.referee);
    if (!liveEligibleSet.has(re) || rr === re) continue;
    const pk = rr + ":" + re;
    if (!seenRefPair.has(pk)) { seenRefPair.add(pk); liveRefCount[rr] = (liveRefCount[rr] || 0) + 1; }
  }

  const list = [];
  for (const a of cands) {
    const feat = baseFeatures.get(a);
    feat.refValid = liveRefCount[a] || 0;
    const w = computeWeight(feat);
    if (w.eligible && w.total > 0) list.push([a, w.total, w.tags]);
  }
  list.sort((p, q) => (p[0] < q[0] ? -1 : 1));
  return list;
}

// ── 开奖状态机内部逻辑（调用方已持有 D1 draw 互斥锁 owner）──────────────────
export async function drawTickLocked(env, db, kv, now, mutexOwner, opts) {
  const o = opts || {};
  const log = [];
  await ensureLuckySchema(db);
  const cfg = await getCfg(kv);
  let round = await roundOf(kv);
  const orphanDr = await kv.get(K_DRAW(round), "json");
  if (orphanDr) {
    round = round + 1;
    await kv.put(K_ROUND, JSON.stringify({ no: round }));
    log.push("自愈期次指针至第 " + round + " 期");
  }

  // ① 过期未领（超 3 天且不在有效 AI checking 租约内）：D1 原子置 gone，奖金自动作废滚回奖池
  const expQ = await db
    .prepare("SELECT pid, r, a, dai FROM lucky_wins WHERE (st IN ('up', 'bad') OR (st = 'checking' AND claim_exp <= ?)) AND ? > due + ? LIMIT 40")
    .bind(now, now, GRACE_MS).all();
  for (const row of (expQ && expQ.results) || []) {
    const upd = await db
      .prepare("UPDATE lucky_wins SET st = 'gone', claim_nonce = '', claim_exp = 0, updated_at = ? WHERE pid = ? AND (st IN ('up', 'bad') OR (st = 'checking' AND claim_exp <= ?)) AND ? > due + ?")
      .bind(now, row.pid, now, now, GRACE_MS).run();
    if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) continue;
    const w = (await kv.get(K_WIN(row.r, row.a), "json")) || { r: row.r, a: row.a, dai: row.dai };
    w.st = "gone"; w.goneAt = now;
    await wPut(kv, w);
    log.push("过期作废滚回奖池：第 " + row.r + " 期 " + sh(row.a) + " " + row.dai + " DAI");
    try { await pushInbox(kv, row.a, "sys", "🎲 幸运随机空投第 " + row.r + " 期的 " + row.dai + " DAI 已超领奖截止时间未领，已作废并滚回奖池。", "#/lucky"); } catch (e) {}
  }

  // ② 保守顺序读取奖池（先 D1 负债+在途期次预算 → 后链上 DAI 余额）
  const dr = round > 1 ? await kv.get(K_DRAW(round - 1), "json") : null;
  let pool = null, cur = dr ? { r: dr.r, st: dr.st } : null;
  try { pool = (await readConservativePool(db, dr)).pool; }
  catch (e) { log.push("奖池余额暂未读到：" + String((e && e.message) || e).slice(0, 80)); }

  // ③ 推进两阶段可验证抽签状态机
  try {
    if (dr && dr.st === "close") {
      const R = dr.r;
      const anchored = await db.prepare("SELECT * FROM lucky_rounds WHERE r = ?").bind(R).first();
      if (anchored) {
        if (anchored.st === "cancelled") { dr.st = "cancelled"; dr.why = "已按 D1 同步取消"; }
        else { dr.snapHash = anchored.snap_hash; dr.seedBlock = Number(anchored.seed_block); dr.drawBudget = Number(anchored.budget); dr.st = "commit"; }
        await kv.put(K_DRAW(R), JSON.stringify(dr));
        log.push("第 " + R + " 期从 D1 锚点恢复状态：" + dr.st);
      } else if (now - Number(dr.closeAt || 0) >= (dr.manual ? 0 : CLOSE_WAIT_MS)) {
        const list = await buildPoolSnapshot(db, kv, now);
        if (mutexOwner && !(await renewMutex(db, "draw", mutexOwner, DRAW_MUTEX_MS))) throw new Error("开奖互斥锁已失效");
        const freshPool = (await readConservativePool(db, null)).pool;
        const safeBudget = Math.min(Number(dr.drawBudget || 0), freshPool.avail);
        const minReq = dr.manual ? cfg.minManual : cfg.minDraw;
        if (list.length < cfg.minParticipants || safeBudget < minReq) {
          dr.st = "cancelled";
          dr.why = list.length < cfg.minParticipants ? "合格钱包数不足 " + cfg.minParticipants + " 人，自动取消" : "最新可用奖池不足门槛，自动取消";
          await db.prepare("INSERT OR IGNORE INTO lucky_rounds (r, st, snap_hash, seed_block, budget, updated_at) VALUES (?, 'cancelled', '', 0, 0, ?)").bind(R, now).run();
          await kv.put(K_DRAW(R), JSON.stringify(dr));
          log.push("第 " + R + " 期取消：" + dr.why);
        } else {
          const latest = parseBlockNum(await rpc("eth_blockNumber", []));
          const snapStr = JSON.stringify(list), snapHash = "0x" + (await sha256Hex(snapStr)), seedBlock = latest + SEED_AHEAD;
          await kv.put(K_SNAPH(snapHash), snapStr);
          await kv.put(K_SNAP(R), snapStr);
          await db.prepare("INSERT OR IGNORE INTO lucky_rounds (r, st, snap_hash, seed_block, budget, updated_at) VALUES (?, 'commit', ?, ?, ?, ?)").bind(R, snapHash, seedBlock, safeBudget, now).run();
          const savedR = await db.prepare("SELECT * FROM lucky_rounds WHERE r = ?").bind(R).first();
          if (savedR && savedR.st === "cancelled") {
            dr.st = "cancelled"; await kv.put(K_DRAW(R), JSON.stringify(dr));
            log.push("第 " + R + " 期已在 D1 取消");
          } else {
            dr.drawBudget = Number((savedR && savedR.budget) || safeBudget);
            dr.snapAt = now; dr.n = list.length; dr.tickets = list.reduce((s, x) => s + x[1], 0);
            dr.snapHash = (savedR && savedR.snap_hash) || snapHash;
            dr.seedBlock = Number((savedR && savedR.seed_block) || seedBlock);
            dr.st = "commit";
            await kv.put(K_DRAW(R), JSON.stringify(dr));
            log.push("第 " + R + " 期封榜：" + list.length + " 钱包 / " + dr.tickets + " 签，预算 " + dr.drawBudget + " DAI，种子块 #" + dr.seedBlock);
          }
        }
      } else {
        log.push("第 " + dr.r + " 期已封榜，等待同步");
      }
    } else if (dr && dr.st === "commit") {
      const R = dr.r;
      let d1Round = await db.prepare("SELECT * FROM lucky_rounds WHERE r = ?").bind(R).first();
      if (d1Round && d1Round.st === "cancelled") {
        dr.st = "cancelled"; dr.why = dr.why || "已按 D1 同步取消";
        await kv.put(K_DRAW(R), JSON.stringify(dr));
        log.push("第 " + R + " 期已在 D1 取消，同步 KV 终止推进");
      } else {
        const latest = parseBlockNum(await rpc("eth_blockNumber", []));
        const seedBlk = Number((d1Round && d1Round.seed_block) || dr.seedBlock);
        const snapHash = (d1Round && d1Round.snap_hash) || dr.snapHash;
        if (!Number.isSafeInteger(seedBlk) || seedBlk <= 0) throw new Error("种子区块号异常，拒绝开奖");
        if (latest >= seedBlk + SEED_CONF) {
          const list = (await kv.get(K_SNAPH(snapHash), "json")) || (await kv.get(K_SNAP(R), "json")) || [];
          if ("0x" + (await sha256Hex(JSON.stringify(list))) !== snapHash) throw new Error("快照指纹不匹配，拒绝开奖");
          if (!d1Round || !/^0x[0-9a-f]{64}$/.test(d1Round.seed || "")) {
            const b = await rpc("eth_getBlockByNumber", ["0x" + seedBlk.toString(16), false]);
            const fetchedSeed = String((b && b.hash) || "").toLowerCase();
            if (!/^0x[0-9a-f]{64}$/.test(fetchedSeed)) throw new Error("种子区块哈希读取失败");
            const mix = fetchedSeed + ":" + snapHash + ":r" + R;
            if (!d1Round) {
              await db.prepare("INSERT OR IGNORE INTO lucky_rounds (r, st, snap_hash, seed_block, seed, seed_mix, budget, updated_at) VALUES (?, 'staging', ?, ?, ?, ?, ?, ?)").bind(R, snapHash, seedBlk, fetchedSeed, mix, Number(dr.drawBudget || 0), now).run();
            } else {
              await db.prepare("UPDATE lucky_rounds SET st = 'staging', seed = ?, seed_mix = ?, updated_at = ? WHERE r = ? AND st = 'commit' AND seed = ''").bind(fetchedSeed, mix, now, R).run();
            }
            d1Round = await db.prepare("SELECT * FROM lucky_rounds WHERE r = ?").bind(R).first();
          }
          if (!d1Round || d1Round.st === "cancelled") {
            dr.st = "cancelled"; await kv.put(K_DRAW(R), JSON.stringify(dr));
          } else {
            if (d1Round.snap_hash !== snapHash || Number(d1Round.seed_block) !== seedBlk || !/^0x[0-9a-f]{64}$/.test(d1Round.seed)) {
              throw new Error("D1 期次锚定记录与快照不一致，拒绝开奖");
            }
            const seed = d1Round.seed, effectiveSeed = d1Round.seed_mix, lockedBudget = Number(d1Round.budget);
            const { winners, plan } = await drawLuckyWinners(list, effectiveSeed, lockedBudget);
            if (mutexOwner && !(await renewMutex(db, "draw", mutexOwner, DRAW_MUTEX_MS))) throw new Error("开奖互斥锁已失效，中止写库");
            if (d1Round.st === "staging") {
              for (let i = 0; i < winners.length; i += 40) {
                const chunk = winners.slice(i, i + 40);
                await db.batch(
                  chunk.map((x) =>
                    db.prepare("INSERT OR IGNORE INTO lucky_wins (pid, r, a, tier, rank, dai, st, due, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'staging', 0, ?)").bind("lk:" + R + ":" + x.a, R, x.a, x.tier, x.rank || 0, x.dai, now)
                  )
                );
              }
              const chk = await db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(dai), 0) AS tot FROM lucky_wins WHERE r = ?").bind(R).first();
              if (!chk || Number(chk.cnt) !== winners.length || Math.abs(Number(chk.tot) - plan.total) > 0.02) {
                throw new Error("D1 中奖落盘核对不完整（" + (chk && chk.cnt) + "/" + winners.length + "），等待重试");
              }
              const pubAt = Date.now(), dueAt = pubAt + CLAIM_MS;
              await db.batch([
                db.prepare("UPDATE lucky_wins SET st = 'up', due = ?, updated_at = ? WHERE r = ? AND st = 'staging'").bind(dueAt, pubAt, R),
                db.prepare("UPDATE lucky_rounds SET st = 'drawn', alloc_total = ?, draw_at = ?, due_at = ?, updated_at = ? WHERE r = ? AND st = 'staging'").bind(plan.total, pubAt, dueAt, pubAt, R),
              ]);
              d1Round = await db.prepare("SELECT * FROM lucky_rounds WHERE r = ?").bind(R).first();
            }
            if (!d1Round || d1Round.st !== "drawn") throw new Error("D1 期次尚未发布为 drawn，中止同步 KV");
            const drawAt = Number(d1Round.draw_at || now), dueAt = Number(d1Round.due_at || (drawAt + CLAIM_MS));
            for (const x of winners) {
              const old = await kv.get(K_WIN(R, x.a), "json");
              if (!old) await wPut(kv, wNew(R, x, drawAt, dueAt));
            }
            dr.snapHash = snapHash; dr.seedBlock = seedBlk; dr.drawBudget = lockedBudget;
            dr.seed = seed; dr.seedMix = effectiveSeed; dr.at = drawAt; dr.due = dueAt;
            dr.n = list.length; dr.tickets = list.reduce((s, x) => s + x[1], 0);
            dr.allocTotal = plan.total; dr.leftover = plan.leftover;
            dr.koiCount = plan.koi.length; dr.luckyCount = plan.lucky.length;
            dr.list = winners; dr.told = Number(dr.told || 0); dr.st = "drawn";
            await kv.put(K_DRAW(R), JSON.stringify(dr));
            log.push("第 " + R + " 期开奖：" + winners.length + " 人瓜分 " + plan.total + " DAI");
            const koiLines = winners.filter((x) => x.tier === "koi").map((x) => "🏆 锦鲤 #" + x.rank + "：" + sh(x.a) + " 喜中 " + x.dai + " DAI").join("\n");
            try { await pushInbox(kv, OWNER, "sys", "🎲 幸运随机空投第 " + R + " 期已开奖！\n" + dr.n + " 钱包（" + dr.tickets + " 签）· 派出 " + plan.total + " DAI（" + winners.length + " 人）\n" + koiLines, "#/lucky/admin"); } catch (e) {}
            if (env && env.LUCKY_DEBOX_GROUP) {
              try { await sendDebox(env, env.LUCKY_DEBOX_GROUP, "🎉「🎲 幸运随机空投」第 " + R + " 期开奖！从 " + dr.n + " 钱包抽出 " + winners.length + " 人瓜分 " + plan.total + " DAI 等值 AiLGNS！\n" + koiLines + "\n👉 查中奖：https://ailgns.dev/#/lucky", "group"); } catch (e) {}
            }
          }
        } else {
          log.push("第 " + dr.r + " 期等待种子块 #" + seedBlk + "（当前 #" + latest + "）");
        }
      }
    } else if (dr && dr.st === "drawn" && Number(dr.told || 0) < (dr.list || []).length) {
      const due = bjTime(dr.due), part = dr.list.slice(Number(dr.told || 0), Number(dr.told || 0) + 25);
      for (const x of part) {
        const badge = x.tier === "koi" ? "🏆 超级锦鲤大奖（第 " + x.rank + " 名）" : "🍀 幸运普照奖";
        try { await pushInbox(kv, x.a, "sys", "🎉 恭喜你在「🎲 幸运随机空投」第 " + dr.r + " 期抽中 " + badge + "：" + x.dai + " DAI（自动折发 AiLGNS）！\n两步领奖：① 绑定 .ailgns 主域名；② 发 DeBox 宣传帖并传 1 张截图。" + CLAIM_DAYS + " 天内有效，截止北京时间 " + due + "，逾期作废滚回奖池（官方绝不索要私钥）。", "#/lucky"); } catch (e) {}
      }
      dr.told = Number(dr.told || 0) + part.length;
      await kv.put(K_DRAW(dr.r), JSON.stringify(dr));
      log.push("第 " + dr.r + " 期中奖通知：" + dr.told + "/" + dr.list.length);
    } else if (
      cfg.autoDraw && pool && pool.avail >= cfg.minDraw &&
      ((round === 1 && !dr) ||
        (dr && dr.st === "cancelled") ||
        (dr && dr.st === "drawn" && Number(dr.told || 0) >= (dr.list || []).length && now - Number(dr.at || 0) > 15 * 60e3 && now - Number(dr.closeAt || 0) >= cfg.cooldownH * 3600e3))
    ) {
      const activeD1 = await db.prepare("SELECT r, st FROM lucky_rounds WHERE st IN ('commit', 'staging') LIMIT 1").first();
      const dupRoundD1 = await db.prepare("SELECT r FROM lucky_rounds WHERE r = ?").bind(round).first();
      if (activeD1 || dupRoundD1) {
        log.push("D1 存在在途或已锚定期次（r=" + ((activeD1 && activeD1.r) || round) + "），本轮禁止新开期");
      } else {
        const snapPreview = await buildPoolSnapshot(db, kv, now);
        if (mutexOwner && !(await renewMutex(db, "draw", mutexOwner, DRAW_MUTEX_MS))) throw new Error("开奖互斥锁已失效，中止自动建期");
        if (snapPreview.length >= cfg.minParticipants) {
          const { pool: fresh, sum: freshSum } = await readConservativePool(db, dr);
          if (!(freshSum.activeRounds || []).length && fresh.avail >= cfg.minDraw) {
            const nextDr = { r: round, st: "close", manual: false, closeAt: now, bal: fresh.bal, owed: fresh.owed, avail: fresh.avail, drawBudget: fresh.avail };
            await kv.put(K_DRAW(round), JSON.stringify(nextDr));
            await kv.put(K_ROUND, JSON.stringify({ no: round + 1 }));
            cur = { r: round, st: "close" };
            log.push("可用奖池 " + fresh.avail + " DAI ≥ " + cfg.minDraw + " DAI：启动第 " + round + " 期封榜");
          }
        } else {
          log.push("合格钱包仅 " + snapPreview.length + "/" + cfg.minParticipants + "，等待达标");
        }
      }
    }
  } catch (e) {
    log.push("⚠️ 开奖推进异常（下轮重试）：" + String((e && e.message) || e).slice(0, 120));
  }

  // ④ 跨 tick 持久化游标分页扫描待发名单（回绕且按 pid 去重）；严格核验 .ailgns 主域名+归属+非被盗，退回复核前单钱包二次复核防节点滞后误伤
  const pay = [], seenPay = new Set();
  const savedCur = (await kv.get(K_PAYCUR, "json").catch(() => null)) || { r: 0, a: "" };
  let curR = Number(savedCur.r || 0), curA = String(savedCur.a || ""), wrapped = false;
  async function demoteToRv(row, addr, whyTxt, notifyUserTxt) {
    const upd = await db.prepare("UPDATE lucky_wins SET st = 'rv', updated_at = ? WHERE pid = ? AND st = 'ok'").bind(now, row.pid).run().catch(() => null);
    if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) return;
    const kvW = (await kv.get(K_WIN(row.r, addr), "json").catch(() => null)) || { r: row.r, a: addr, dai: Number(row.dai) };
    kvW.st = "rv"; kvW.rej = whyTxt;
    await wPut(kv, kvW).catch(() => {});
    try { await pushInbox(kv, OWNER, "sys", "🎲 幸运随机空投待发退回复核：第 " + row.r + " 期 " + sh(addr) + "（" + whyTxt + "）", "#/lucky/admin"); } catch (e) {}
    if (notifyUserTxt) {
      try { await pushInbox(kv, addr, "sys", notifyUserTxt, "#/names"); } catch (e) {}
    }
  }
  const runStrictBatch = o.strictPrimaryBatch || strictAilgnsPrimaryBatch;
  const runPrimaryOf = o.primaryOf || ailgnsPrimaryOf;
  try {
    for (let page = 0; page < 20 && pay.length < 50; page++) {
      const okQ = await db.prepare("SELECT pid, r, a, dai FROM lucky_wins WHERE st = 'ok' AND (r > ? OR (r = ? AND a > ?)) ORDER BY r ASC, a ASC LIMIT 50").bind(curR, curR, curA).all();
      const batch = (okQ && okQ.results) || [];
      if (!batch.length) {
        if (!wrapped && (curR > 0 || curA !== "")) { curR = 0; curA = ""; wrapped = true; continue; }
        curR = 0; curA = ""; break;
      }
      const pm = await runStrictBatch(batch.map((x) => lc(x.a))).catch(() => ({}));
      if (!Object.keys(pm).length) {
        log.push("⚠️ 待发队列 .ailgns 主域名核验暂不可用，本轮跳过");
        break;
      }
      let lastProc = null;
      for (const row of batch) {
        if (pay.length >= 50) break;
        lastProc = row;
        if (seenPay.has(row.pid)) continue;
        const addr = lc(row.a);
        if (typeof pm[addr] !== "string") continue;
        if (pm[addr] === "") {
          // 退回复核前单钱包二次实查（内置空值重试，防单节点滞后误退正常已过审单）
          const rechk = await runPrimaryOf(addr).catch(() => ({ ok: null }));
          if (rechk.ok === null) continue;
          if (rechk.ok === false) {
            const reasonTxt = rechk.reason === "stolen_domain"
              ? "过审后主域名命中被盗名单，已转人工复核"
              : "过审后链上未绑定名下有效 .ailgns 主域名，请核对";
            await demoteToRv(
              row, addr, reasonTxt,
              "⚠️ 你的幸运随机空投第 " + row.r + " 期（" + row.dai + " DAI）发币前核验未通过：请确认当前钱包持有并绑定了名下有效、未过期、非被盗的 .ailgns 主域名，设好后等待复核发币。"
            );
            log.push("↩️ 失 .ailgns 主域名退回复核：" + sh(addr));
            continue;
          }
        }
        const safe = await checkRecipientSafe(kv, addr);
        if (!safe.ok) {
          if (safe.transient) continue;
          await demoteToRv(row, addr, "发奖前风控拦截：" + safe.reason);
          log.push("🚫 风控退回复核：" + sh(addr) + "（" + safe.reason + "）");
          continue;
        }
        seenPay.add(row.pid);
        pay.push({ id: row.pid, a: addr, amt: Number(row.dai) });
      }
      if (lastProc) { curR = Number(lastProc.r); curA = String(lastProc.a); }
      if (batch.length < 50 && pay.length < 50) {
        if (!wrapped && (savedCur.r > 0 || savedCur.a)) { curR = 0; curA = ""; wrapped = true; continue; }
        curR = 0; curA = ""; break;
      }
    }
  } catch (e) {
    log.push("⚠️ 待发队列扫描异常（下轮重试）：" + String((e && e.message) || e).slice(0, 120));
  }
  await kv.put(K_PAYCUR, JSON.stringify({ r: curR, a: curA })).catch(() => {});

  const [stuckQ, staleRvQ, staleOkQ] = await Promise.all([
    db.prepare("SELECT pid, r, a, dai, lock_at FROM lucky_wins WHERE st = 'lock' AND lock_at > 0 AND lock_at < ? ORDER BY lock_at ASC, pid ASC LIMIT 100").bind(now - STUCK_MS).all(),
    db.prepare("SELECT COUNT(*) AS n FROM lucky_wins WHERE st = 'rv' AND updated_at > 0 AND updated_at < ?").bind(now - RV_REMIND_MS).first(),
    db.prepare("SELECT COUNT(*) AS n FROM lucky_wins WHERE st = 'ok' AND updated_at > 0 AND updated_at < ?").bind(now - OK_REMIND_MS).first(),
  ]);
  const stuck = ((stuckQ && stuckQ.results) || []).map((x) => ({ id: x.pid, a: lc(x.a), amt: Number(x.dai) }));
  const seeds = {};
  for (const r of new Set(pay.concat(stuck).map((x) => Number(x.id.split(":")[1])))) {
    try {
      const d1R = await db.prepare("SELECT seed_block FROM lucky_rounds WHERE r = ?").bind(r).first();
      const sb = Number((d1R && d1R.seed_block) || 0);
      if (sb > 0) { seeds[r] = sb; continue; }
      const d = await kv.get(K_DRAW(r), "json");
      if (d && d.seedBlock) seeds[r] = d.seedBlock;
    } catch (e) {}
  }

  for (const x of stuck) {
    try { await alertOwner(env, kv, "lkstuck:" + x.id, 6 * 3600, "🎲 幸运随机空投卡在「发放中」：" + sh(x.a) + " " + x.amt + " DAI（" + x.id + "），请到账本核对后决定是否人工解锁或 settle_lock 核销。", "#/scan/" + LUCKY_POOL); } catch (e) {}
  }
  if (Number((staleRvQ && staleRvQ.n) || 0) > 0) {
    try { await alertOwner(env, kv, "lkrvstale", 24 * 3600, "🎲 幸运随机空投有 " + staleRvQ.n + " 笔待复核超 48 小时，请到后台处理。", "#/lucky/admin"); } catch (e) {}
  }
  if (Number((staleOkQ && staleOkQ.n) || 0) > 0) {
    try { await alertOwner(env, kv, "lkokstale", 12 * 3600, "🎲 幸运随机空投有 " + staleOkQ.n + " 笔已过审超 24 小时未发币，请检查卖单或发奖机。", "#/lucky/admin"); } catch (e) {}
  }

  if (dr && cur && cur.r === dr.r) cur.st = dr.st;
  return { pool: LUCKY_POOL, round, cfg, draw: cur, bal: pool && pool.bal, owed: pool && pool.owed, avail: pool && pool.avail, pay, stuck, seeds, log };
}

export async function drawTick(env, db, kv, now) {
  const owner = "tick:" + crypto.randomUUID();
  if (!(await acquireMutex(db, "draw", owner, DRAW_MUTEX_MS, now))) {
    return { pool: LUCKY_POOL, busy: true, pay: [], stuck: [], seeds: {}, log: ["开奖状态机正在执行中，本轮跳过"] };
  }
  try { return await drawTickLocked(env, db, kv, now, owner); }
  finally { await releaseMutex(db, "draw", owner); }
}

export async function drawView(db, kv, round) {
  await ensureLuckySchema(db);
  const ds = [];
  for (const r of [round - 1, round - 2, round - 3]) {
    if (r >= 1) { const d = await kv.get(K_DRAW(r), "json"); if (d && d.st !== "cancelled") ds.push(d); }
  }
  const roundIds = ds.map((d) => Number(d.r));
  const [owedSum, paidListQ, drawWinsQ] = await Promise.all([
    dbOwedSummary(db),
    db.prepare("SELECT r, a, tier, rank, dai, ail, tx_hash FROM lucky_wins WHERE st = 'paid' ORDER BY updated_at DESC LIMIT 30").all(),
    roundIds.length
      ? db.prepare("SELECT r, a, st, tx_hash, ail FROM lucky_wins WHERE r IN (" + roundIds.map(() => "?").join(",") + ")").bind(...roundIds).all()
      : Promise.resolve({ results: [] }),
  ]);
  const winByRA = {};
  for (const x of (drawWinsQ && drawWinsQ.results) || []) winByRA[x.r + ":" + lc(x.a)] = x;
  const draws = ds.map((d) => {
    const v = { r: d.r, st: d.st, closeAt: d.closeAt || 0, n: d.n || 0, tickets: d.tickets || 0, drawBudget: d.drawBudget || 0, allocTotal: d.allocTotal || 0, koiCount: d.koiCount || 0, luckyCount: d.luckyCount || 0, seedBlock: d.seedBlock || 0, snapHash: d.snapHash || "", seed: d.seed || "", seedMix: d.seedMix || "", at: d.at || 0, due: d.due || 0 };
    if (d.st === "drawn") {
      v.list = (d.list || []).map((x) => {
        const w = winByRA[d.r + ":" + lc(x.a)];
        return { a: x.a, tier: x.tier, rank: x.rank || 0, dai: x.dai, tickets: x.tickets || 0, tags: x.tags || [], st: (w && w.st) || "up", tx: (w && w.tx_hash) || "", ail: Number((w && w.ail) || 0) };
      });
    }
    return v;
  });
  let pool = null;
  try { pool = poolOf(await poolBal(), owedSum.owed, ds[0] || null, owedSum.activeRounds); }
  catch (e) { pool = { a: LUCKY_POOL, bal: null, owed: owedSum.owed, avail: null }; }
  const paid = ((paidListQ && paidListQ.results) || []).map((x) => ({ r: Number(x.r), a: lc(x.a), tier: x.tier || "lucky", rank: Number(x.rank || 0), dai: Number(x.dai), ail: Number(x.ail || 0), tx: x.tx_hash || "" }));
  return { draws, pool, paid, totalPaidCount: owedSum.paidCount, totalPaidDai: owedSum.paidDai };
}

export async function snapView(kv, r) {
  const d = await kv.get(K_DRAW(r), "json");
  if (!d) return null;
  const l = (d.snapHash ? await kv.get(K_SNAPH(d.snapHash), "json") : null) || (await kv.get(K_SNAP(r), "json")) || [];
  return { r, st: d.st, drawBudget: d.drawBudget || 0, allocTotal: d.allocTotal || 0, seed: d.seed || "", seedMix: d.seedMix || (d.seed ? d.seed + ":" + d.snapHash + ":r" + r : ""), seedBlock: d.seedBlock || 0, snapHash: d.snapHash || "", list: l };
}
