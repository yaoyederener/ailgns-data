// 💴 CNH 合规出金净收入核算 & 客户本金隔离共用模块（纯函数 + D1/KV 幂等对账）
// 核心口径（站长 2026-12-21 定）：
//   1) 客户转入谷歌主收款钱包（0xedb9…1e6）的 CNH 出金 DAI/代币 100% 属于过账通道本金，严禁计入「其它直转 / 会员付款 / 实际到账」；
//   2) 真实业务净营收仅按已完结（status = 'done'）订单的平台净服务费入账：
//      · DAI / USDT：quote.platformFeeUsd（默认 1.70%，不含 BAXS 0.30% 换汇费，不含客户本金）
//      · AiLGNS / LGNS：quote.platformFeeUsd + quote.spreadUsd（不含 BAXS 0.30%）
//   3) 所有账本均以 D1（CNH_DB）cnh_rev_ledger / cnh_tx_claims / cnh_locks 为强一致权威源，突破 KV cnh:idx:v1 300 笔上限，支持 300 万美金/日高并发无竞态失账；
//   4) 待分配余额与「超 1 万提醒」同块高快照核算并扣除主钱包中尚未归集的在途 CNH 客户本金（涵盖 DAI/AiLGNS/LGNS 与超付差额，全链路 fail-closed）。

import { bjDay } from "./stats.js";
import { keccak256 } from "./evmsig.js";
import { normalizeAsset, round2, round4, round6 } from "./cnh.js";

export const CNH_TREASURY = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
export const CNH_SWEEPER_V1 = "0x0188cb88025571652853c847f6db7bddf4abba54";
export const CNH_SWEEPER_V2 = "0xbf962402ffeb49e695d22b53bfea421b94594931";
export const CNH_SWEEPERS = new Set([CNH_SWEEPER_V1, CNH_SWEEPER_V2]);
export const CNH_REV_SINCE = "2026-12-15";
// 仅对 V2 JIT 架构启用日（2026-12-20 UTC）之后的活跃在途订单做主钱包待分配扣除，不因 72h 超时 fail-open 漏扣活跃在途单
const JIT_RESERVE_FLOOR_MS = Date.parse("2026-12-20T00:00:00Z");
const RECENT_DONE_WINDOW_MS = 2 * 3600e3;
const FALLBACK_DONE_WINDOW_MS = 15 * 60e3;
const KV_GRACE_MS = 10 * 60e3;
const MISSING_KV_EXPIRE_MS = 24 * 3600e3;
const DEFAULT_MAX_SINGLE_DAI = 50000;
const UNSWEPT_MAX_ROWS = 200;

export const CNH_LEGACY_TEST_IDS = new Set([
  "CNH-20261217-CFE8", "CNH-20261217-5SQ8", "CNH-20261217-1J9M", "CNH-20261217-MV4D",
  "CNH-20261217-F0GL", "CNH-20261217-BO33", "CNH-20261217-WSB8", "CNH-20261216-8RL0",
  "CNH-20261216-GBIC", "CNH-20261216-2JZZ", "CNH-20261216-GW1Y", "CNH-20261215-T0B5",
  "CNH-20261215-4HR8", "CNH-20261215-UIBA", "CNH-20261218-JS4Z"
]);

const lc = (x) => String(x || "").trim().toLowerCase();
const IS_TX_HASH = (x) => /^0x[0-9a-f]{64}$/.test(lc(x));
const IS_HEX_BLOCK = (x) => typeof x === "string" && /^0x[0-9a-fA-F]+$/.test(x);
// 严格 ABI bool 单字校验（仅接受 32 字节且数值为 0 或 1）
function parseAbiBoolWord(raw) {
  if (typeof raw !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(raw)) return null;
  const v = BigInt(raw);
  if (v === 0n) return false;
  if (v === 1n) return true;
  return null;
}

function keccakHex(str) {
  const bytes = keccak256(new TextEncoder().encode(String(str || "")));
  return "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const SEL_IS_ORDER_SWEPT = keccakHex("isOrderSwept(bytes32)").slice(0, 10);
export const SEL_SWEEPER_LIMITS = keccakHex("limits()").slice(0, 10);

export function sliceOrderKeyBytes32(orderId, idx) {
  return keccakHex(String(orderId || "").trim().toUpperCase() + "#p" + Math.max(0, Math.floor(Number(idx) || 0)));
}

// 与 Mac mini anubis_gale_sweeper.py 完全同口径的切片数量与单片金额拆分（精确到 0.01 DAI 整数分）
// 返回：正常数组（n <= 200）；[]（不足 10 DAI 不可扫）；null（切片数超 200 上限或异常，调用方必须 fail-closed 按全额预留！）
export function planOrderSlices(orderId, creditedAmt, maxSingleDai) {
  const oid = String(orderId || "").trim().toUpperCase();
  const capDai = Number(maxSingleDai) >= 10 && Number(maxSingleDai) <= 100000 ? Number(maxSingleDai) : DEFAULT_MAX_SINGLE_DAI;
  const totalCents = Math.floor(Number(creditedAmt || 0) * 100 + 1e-9);
  const capCents = Math.floor(capDai * 100);
  if (!oid || totalCents < 1000 || capCents < 1000) return [];
  const n = Math.ceil(totalCents / capCents);
  if (n <= 0 || n > 200 || totalCents < n * 1000) return null;
  const base = Math.floor(totalCents / n);
  const rem = totalCents % n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const cents = base + (i < rem ? 1 : 0);
    out.push({ idx: i, keyBytes32: sliceOrderKeyBytes32(oid, i), amtDai: cents / 100 });
  }
  return out;
}

// 纯函数：提取单笔 CNH 订单的真实平台净服务费（DAI/USDT 仅 1.70%，AiLGNS/LGNS 含滑点差价；严格排除 BAXS 0.30% 与客户本金）
export function calcOrderPlatformFee(order) {
  const zero = { volUsd: 0, feeUsd: 0, platFeeUsd: 0, spreadUsd: 0, baxsFeeUsd: 0, cnhNet: 0, actualAmt: 0, creditedAmt: 0 };
  if (!order || typeof order !== "object") return zero;
  const oid = String(order.id || "").trim().toUpperCase();
  if (oid && CNH_LEGACY_TEST_IDS.has(oid)) return zero;

  const net = String(order.net || "ANUBIS").toUpperCase();
  const asset = normalizeAsset(order.asset || (net === "ANUBIS" ? "DAI" : "USDT"));
  const q = order.quote && typeof order.quote === "object" ? order.quote : {};
  const nonNeg = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const creditedAmt = round6(nonNeg(order.creditedAmt != null ? order.creditedAmt : (order.tokenAmt != null ? order.tokenAmt : order.usdt)));
  const actualAmt = round6(Math.max(creditedAmt, nonNeg(order.actualAmt)));
  const volUsd = round2(nonNeg(q.equivUsdt != null ? q.equivUsdt : (order.usdt != null ? order.usdt : creditedAmt)));
  const usdGross = round4(nonNeg(q.usdGross) || volUsd);
  const hasExplicitPlat = q.platformFeeUsd !== undefined && q.platformFeeUsd !== null && Number.isFinite(Number(q.platformFeeUsd)) && Number(q.platformFeeUsd) >= 0;
  const explicitPlatZero = hasExplicitPlat && Number(q.platformFeeUsd) === 0 && Number(q.platformFeeBps) === 0;

  let platFeeUsd = 0;
  if (hasExplicitPlat && (Number(q.platformFeeUsd) > 0 || explicitPlatZero)) {
    platFeeUsd = round4(Number(q.platformFeeUsd));
  } else if (usdGross > 0) {
    const bps = Number.isFinite(Number(q.platformFeeBps)) && Number(q.platformFeeBps) >= 0 && Number(q.platformFeeBps) <= 200
      ? Number(q.platformFeeBps)
      : 170;
    platFeeUsd = round4(usdGross * (bps / 10000));
  }
  const isVolatile = asset === "AiLGNS" || asset === "LGNS";
  const spreadUsd = isVolatile ? round4(nonNeg(q.spreadUsd)) : 0;
  const baxsFeeUsd = q.baxsCryptoFeeUsd !== undefined && Number.isFinite(Number(q.baxsCryptoFeeUsd)) && Number(q.baxsCryptoFeeUsd) >= 0
    ? round4(Number(q.baxsCryptoFeeUsd))
    : (usdGross > 0 ? round4(usdGross * ((Number.isFinite(Number(q.baxsFeeBps)) ? Number(q.baxsFeeBps) : 30) / 10000)) : 0);

  // 异常脏数据防线：稳定币单笔平台净费不超过本金 2.5%，波动代币（含滑点差价）不超过 4.5%
  const rawFee = round4(platFeeUsd + spreadUsd);
  const maxSaneFee = volUsd > 0 ? round4(volUsd * (isVolatile ? 0.045 : 0.025)) : 0;
  const feeUsd = maxSaneFee > 0 ? Math.min(rawFee, maxSaneFee) : 0;
  const cnhNet = round2(nonNeg(order.actualCnh) || nonNeg(q.cnhNet));

  return { volUsd, feeUsd, platFeeUsd, spreadUsd, baxsFeeUsd, cnhNet, actualAmt, creditedAmt };
}

// D1 账本表按实例惰性建表（兼容零停机部署；失败自动清缓存下次重试）
const schemaReadyByDb = new WeakMap();
export async function ensureCnhRevSchema(db) {
  if (!db) return false;
  let p = schemaReadyByDb.get(db);
  if (!p) {
    p = (async () => {
      await db.batch([
        db.prepare(
          "CREATE TABLE IF NOT EXISTS cnh_rev_ledger (" +
          "order_id TEXT PRIMARY KEY, " +
          "net TEXT NOT NULL, " +
          "asset TEXT NOT NULL, " +
          "deposit_addr TEXT NOT NULL DEFAULT '', " +
          "tx_hash TEXT NOT NULL DEFAULT '', " +
          "wallet TEXT NOT NULL DEFAULT '', " +
          "status TEXT NOT NULL, " +
          "claim_day TEXT NOT NULL DEFAULT '', " +
          "done_day TEXT NOT NULL DEFAULT '', " +
          "claimed_at INTEGER NOT NULL DEFAULT 0, " +
          "done_at INTEGER NOT NULL DEFAULT 0, " +
          "actual_amt REAL NOT NULL DEFAULT 0, " +
          "credited_amt REAL NOT NULL DEFAULT 0, " +
          "vol_usd REAL NOT NULL DEFAULT 0, " +
          "fee_usd REAL NOT NULL DEFAULT 0, " +
          "baxs_fee_usd REAL NOT NULL DEFAULT 0, " +
          "cnh_net REAL NOT NULL DEFAULT 0, " +
          "updated_at INTEGER NOT NULL DEFAULT 0)"
        ),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_rev_done_day ON cnh_rev_ledger(done_day, status)"),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_rev_claim_day ON cnh_rev_ledger(claim_day)"),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_rev_tx ON cnh_rev_ledger(net, tx_hash)"),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_rev_status ON cnh_rev_ledger(status)")
      ]);
      return true;
    })().catch((e) => {
      schemaReadyByDb.delete(db);
      throw e;
    });
    schemaReadyByDb.set(db, p);
  }
  return p;
}

const RANK_SQL = (col) =>
  "CASE " + col +
  " WHEN 'legacy_test' THEN 99" +
  " WHEN 'refunded' THEN 50" +
  " WHEN 'cancelled' THEN 50" +
  " WHEN 'done' THEN 40" +
  " WHEN 'baxs_processing' THEN 30" +
  " WHEN 'usdt_received' THEN 20" +
  " WHEN 'manual_blocked' THEN 20" +
  " WHEN 'paid_usdt' THEN 15" +
  " WHEN 'pending_usdt' THEN 10" +
  " ELSE 0 END";

// 原子写入/更新单笔订单至 D1 cnh_rev_ledger（并发安全，全字段单调状态保护：低秩旧快照到达时绝不篡改终态或更高秩的金额/状态/时间）
export async function upsertCnhRevOrder(db, order, opts) {
  if (!db || !order || !order.id) return false;
  const oid = String(order.id).trim().toUpperCase();
  if (!oid) return false;
  await ensureCnhRevSchema(db);

  const o = opts || {};
  const isLegacy = CNH_LEGACY_TEST_IDS.has(oid);
  const net = String(order.net || "ANUBIS").toUpperCase();
  const asset = normalizeAsset(order.asset || (net === "ANUBIS" ? "DAI" : "USDT"));
  const depositAddr = lc(order.depositAddr || (net === "ANUBIS" ? CNH_TREASURY : ""));
  const rawTx = String(o.txHash || order.txHash || "").trim();
  const txHash = net === "ANUBIS" ? lc(rawTx) : rawTx;
  const wallet = lc(order.wallet || order.fromAddr || "");
  const status = isLegacy ? "legacy_test" : String(o.status || order.status || "pending_usdt");
  const isDone = status === "done" && !isLegacy;
  const feeInfo = (isLegacy || status === "refunded" || status === "cancelled")
    ? Object.assign(calcOrderPlatformFee(order), { feeUsd: 0, platFeeUsd: 0, spreadUsd: 0, baxsFeeUsd: 0 })
    : calcOrderPlatformFee(order);

  const claimedAt = Math.max(0, Math.floor(Number(o.claimedAt || order.txSubmittedAt || order.createdAt || 0)));
  const claimDay = claimedAt > 0 ? bjDay(claimedAt) : "";
  const doneAt = isDone ? Math.max(0, Math.floor(Number(o.doneAt || order.doneAt || order.updatedAt || claimedAt || Date.now()))) : 0;
  const doneDay = isDone && doneAt > 0 ? bjDay(doneAt) : "";
  const updatedAt = Date.now();
  const forceStatus = o.forceStatus ? 1 : 0;

  // 单一判定谓词：非 forceStatus 路径下仅允许状态秩 >= 当前秩（且非 legacy_test）时更新业务状态与全部金额字段；被拒回退统一保留原行所有账务字段！
  const curRank = RANK_SQL("cnh_rev_ledger.status");
  const newRank = RANK_SQL("excluded.status");
  const allowCond = "(cnh_rev_ledger.status != 'legacy_test' AND (excluded.status = 'legacy_test' OR ? = 1 OR " + newRank + " >= " + curRank + "))";

  await db.prepare(
    "INSERT INTO cnh_rev_ledger " +
    "(order_id, net, asset, deposit_addr, tx_hash, wallet, status, claim_day, done_day, claimed_at, done_at, actual_amt, credited_amt, vol_usd, fee_usd, baxs_fee_usd, cnh_net, updated_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(order_id) DO UPDATE SET " +
    "net = CASE WHEN " + allowCond + " THEN excluded.net ELSE cnh_rev_ledger.net END, " +
    "asset = CASE WHEN " + allowCond + " THEN excluded.asset ELSE cnh_rev_ledger.asset END, " +
    "deposit_addr = CASE WHEN excluded.deposit_addr != '' AND cnh_rev_ledger.deposit_addr = '' THEN excluded.deposit_addr WHEN " + allowCond + " AND excluded.deposit_addr != '' THEN excluded.deposit_addr ELSE cnh_rev_ledger.deposit_addr END, " +
    "tx_hash = CASE WHEN excluded.tx_hash != '' AND cnh_rev_ledger.tx_hash = '' THEN excluded.tx_hash WHEN " + allowCond + " AND excluded.tx_hash != '' THEN excluded.tx_hash ELSE cnh_rev_ledger.tx_hash END, " +
    "wallet = CASE WHEN excluded.wallet != '' AND cnh_rev_ledger.wallet = '' THEN excluded.wallet WHEN " + allowCond + " AND excluded.wallet != '' THEN excluded.wallet ELSE cnh_rev_ledger.wallet END, " +
    "status = CASE WHEN " + allowCond + " THEN excluded.status ELSE cnh_rev_ledger.status END, " +
    "claim_day = CASE " +
      "WHEN cnh_rev_ledger.claimed_at > 0 AND cnh_rev_ledger.claimed_at >= excluded.claimed_at AND cnh_rev_ledger.claim_day != '' THEN cnh_rev_ledger.claim_day " +
      "WHEN excluded.claim_day != '' THEN excluded.claim_day ELSE cnh_rev_ledger.claim_day END, " +
    "claimed_at = CASE " +
      "WHEN cnh_rev_ledger.claimed_at > excluded.claimed_at THEN cnh_rev_ledger.claimed_at " +
      "ELSE excluded.claimed_at END, " +
    "done_day = CASE WHEN " + allowCond + " THEN (CASE WHEN excluded.status = 'done' AND excluded.done_day = '' THEN cnh_rev_ledger.done_day ELSE excluded.done_day END) ELSE cnh_rev_ledger.done_day END, " +
    "done_at = CASE WHEN " + allowCond + " THEN (CASE WHEN excluded.status = 'done' AND excluded.done_at <= 0 THEN cnh_rev_ledger.done_at ELSE excluded.done_at END) ELSE cnh_rev_ledger.done_at END, " +
    "actual_amt = CASE WHEN " + allowCond + " THEN (CASE WHEN ? = 1 AND excluded.actual_amt > 0 THEN excluded.actual_amt WHEN excluded.actual_amt > cnh_rev_ledger.actual_amt THEN excluded.actual_amt ELSE cnh_rev_ledger.actual_amt END) ELSE cnh_rev_ledger.actual_amt END, " +
    "credited_amt = CASE WHEN " + allowCond + " THEN (CASE WHEN ? = 1 AND excluded.credited_amt > 0 THEN excluded.credited_amt WHEN excluded.credited_amt > cnh_rev_ledger.credited_amt THEN excluded.credited_amt ELSE cnh_rev_ledger.credited_amt END) ELSE cnh_rev_ledger.credited_amt END, " +
    "vol_usd = CASE WHEN " + allowCond + " AND excluded.vol_usd > 0 THEN excluded.vol_usd ELSE cnh_rev_ledger.vol_usd END, " +
    "fee_usd = CASE WHEN " + allowCond + " THEN excluded.fee_usd ELSE cnh_rev_ledger.fee_usd END, " +
    "baxs_fee_usd = CASE WHEN " + allowCond + " THEN excluded.baxs_fee_usd ELSE cnh_rev_ledger.baxs_fee_usd END, " +
    "cnh_net = CASE WHEN " + allowCond + " AND (excluded.cnh_net > 0 OR excluded.status IN ('legacy_test','refunded','cancelled')) THEN excluded.cnh_net ELSE cnh_rev_ledger.cnh_net END, " +
    "updated_at = CASE WHEN " + allowCond + " THEN excluded.updated_at ELSE cnh_rev_ledger.updated_at END"
  ).bind(
    oid, net, asset, depositAddr, txHash, wallet, status, claimDay, doneDay, claimedAt, doneAt,
    feeInfo.actualAmt, feeInfo.creditedAmt, feeInfo.volUsd, feeInfo.feeUsd, feeInfo.baxsFeeUsd, feeInfo.cnhNet, updatedAt,
    // 15 个 allowCond 中的 forceStatus + actual_amt/credited_amt 内部 2 个 forceStatus = 17 个绑定值
    forceStatus, forceStatus, forceStatus, forceStatus, forceStatus, forceStatus,
    forceStatus, forceStatus, forceStatus, forceStatus, forceStatus, forceStatus,
    forceStatus, forceStatus, forceStatus, forceStatus, forceStatus
  ).run();
  return true;
}

// 迟到认领即刻清缓存：verify_anubis 核验通过时按原始链上出块日期失效 adm:d3 / ptn:src4，并直接扣回 ptn:in:<day> 中对应的 extTx
export async function invalidateCnhDayCaches(kv, txTsMs, txHash) {
  if (!kv) return;
  const ts = Number(txTsMs) || Date.now();
  const days = [...new Set([bjDay(ts), bjDay(Date.now())])].filter((d) => d >= CNH_REV_SINCE);
  const h = lc(txHash);
  await Promise.all(days.map(async (day) => {
    try { await kv.delete("adm:d3:" + day); } catch (e) {}
    try { await kv.delete("adm:y3:" + day); } catch (e) {}
    try { await kv.delete("adm:t3:" + day); } catch (e) {}
    if (IS_TX_HASH(h)) {
      try {
        const key = "ptn:in:" + day;
        const cur = await kv.get(key, "json");
        if (cur && Array.isArray(cur.extTx) && cur.extTx.length) {
          let moved = false;
          const keep = [];
          for (const e of cur.extTx) {
            if (Array.isArray(e) && e.length >= 3 && lc(e[0]) === h) {
              const tok = e[1], v = Number(e[2]) || 0;
              if (tok === "dai") { cur.dai = Math.max(0, Number(cur.dai || 0) - v); cur.cnhInDai = Number(cur.cnhInDai || cur.cnhIn || 0) + v; }
              else if (tok === "ail") { cur.ail = Math.max(0, Number(cur.ail || 0) - v); cur.cnhInAil = Number(cur.cnhInAil || 0) + v; }
              cur.n = Math.max(0, Number(cur.n || 0) - 1);
              moved = true;
            } else {
              keep.push(e);
            }
          }
          if (moved) {
            cur.dai = round2(cur.dai); cur.ail = Math.round(cur.ail * 1e4) / 1e4;
            cur.cnhInDai = round2(cur.cnhInDai || 0); cur.cnhInAil = Math.round((cur.cnhInAil || 0) * 1e4) / 1e4;
            cur.cnhIn = cur.cnhInDai;
            cur.extTx = keep.slice(-800);
            await kv.put(key, JSON.stringify(cur), { expirationTtl: 40 * 86400 });
          }
        }
      } catch (e) {}
    }
  }));
  try {
    const src4 = await kv.get("ptn:src4", "json");
    if (src4 && typeof src4 === "object") {
      let dirty = false;
      for (const day of days) {
        if (Object.prototype.hasOwnProperty.call(src4, day)) { delete src4[day]; dirty = true; }
      }
      if (dirty) await kv.put("ptn:src4", JSON.stringify(src4));
    }
  } catch (e) {}
}

// 自动补录/自愈：将 cnh_tx_claims 与 cnh_locks 中缺失或状态/金额漂移的订单同步进 cnh_rev_ledger
// · 支持 Cloudflare KV 最终一致性：10 分钟内读空不写占位行且 complete=false；10 分钟–24 小时写 missing_kv 并定时退避重试（期间仍 complete=false）；超过 24 小时转为 expired_kv 解除阻塞
// · 对权威 cnh_locks 终态（done / refunded / cancelled）以 forceStatus=true 收敛，杜绝漂移死循环
export async function syncMissingCnhRevRows(db, kv, maxBatch, nowMsOpt) {
  if (!db || !kv) return { synced: 0, hasMore: false, complete: false, ok: false };
  await ensureCnhRevSchema(db);
  const nowMs = Number(nowMsOpt) || Date.now();
  const lim = Math.min(80, Math.max(10, Number(maxBatch) || 50));
  const probe = lim + 1;

  const [missClaims, missLocks, drifted, retryMissing] = await Promise.all([
    db.prepare(
      "SELECT c.order_id, c.net, c.tx_hash, c.claimed_at FROM cnh_tx_claims c " +
      "LEFT JOIN cnh_rev_ledger r ON r.order_id = c.order_id " +
      "WHERE r.order_id IS NULL ORDER BY c.claimed_at DESC LIMIT ?"
    ).bind(probe).all(),
    db.prepare(
      "SELECT l.order_id, l.state, l.done_at, l.actual_cnh_fen, l.updated_at FROM cnh_locks l " +
      "LEFT JOIN cnh_rev_ledger r ON r.order_id = l.order_id " +
      "WHERE r.order_id IS NULL AND l.state IN ('done', 'submitting', 'refunded', 'cancelled') " +
      "ORDER BY l.updated_at DESC LIMIT ?"
    ).bind(probe).all(),
    db.prepare(
      "SELECT r.order_id, l.state, l.done_at, l.actual_cnh_fen, l.updated_at FROM cnh_rev_ledger r " +
      "LEFT JOIN cnh_locks l ON l.order_id = r.order_id " +
      "WHERE r.status NOT IN ('legacy_test', 'missing_kv', 'expired_kv') AND (" +
        "(l.state IN ('done', 'refunded', 'cancelled') AND r.status != l.state) " +
        "OR (l.state = 'submitting' AND r.status = 'usdt_received') " +
        "OR (l.state = 'unlocked' AND r.status = 'baxs_processing') " +
        "OR (l.state = 'done' AND l.done_at > 0 AND r.done_at != l.done_at) " +
        "OR (l.state = 'done' AND l.actual_cnh_fen > 0 AND ABS(r.cnh_net * 100 - l.actual_cnh_fen) >= 1) " +
        "OR (r.status IN ('pending_usdt', 'paid_usdt') AND EXISTS (SELECT 1 FROM cnh_tx_claims c WHERE c.order_id = r.order_id AND c.net = 'ANUBIS'))" +
      ") ORDER BY COALESCE(l.updated_at, r.updated_at) DESC LIMIT ?"
    ).bind(probe).all(),
    // 有限退避重试近 24h 内因 KV 最终一致性暂落为 missing_kv 的有效认领
    db.prepare(
      "SELECT order_id, net, tx_hash, claimed_at, updated_at FROM cnh_rev_ledger " +
      "WHERE status = 'missing_kv' AND updated_at <= ? ORDER BY claimed_at DESC LIMIT 10"
    ).bind(nowMs - KV_GRACE_MS).all()
  ]);

  const mcRows = (missClaims && missClaims.results) || [];
  const mlRows = (missLocks && missLocks.results) || [];
  const drRows = (drifted && drifted.results) || [];
  const rmRows = (retryMissing && retryMissing.results) || [];
  let hasMore = mcRows.length > lim || mlRows.length > lim || drRows.length > lim;

  const idSet = new Set();
  const claimMap = Object.create(null);
  const lockMap = Object.create(null);
  for (const r of mcRows.slice(0, lim)) {
    const id = String(r.order_id || "").trim().toUpperCase();
    if (!id) continue;
    idSet.add(id);
    claimMap[id] = { net: String(r.net || "ANUBIS").toUpperCase(), txHash: String(r.tx_hash || ""), claimedAt: Number(r.claimed_at || 0) };
  }
  for (const r of [...mlRows.slice(0, lim), ...drRows.slice(0, lim)]) {
    const id = String(r.order_id || "").trim().toUpperCase();
    if (!id) continue;
    idSet.add(id);
    if (r.state) lockMap[id] = r;
  }
  for (const r of rmRows) {
    const id = String(r.order_id || "").trim().toUpperCase();
    if (!id) continue;
    idSet.add(id);
    if (!claimMap[id]) claimMap[id] = { net: String(r.net || "ANUBIS").toUpperCase(), txHash: String(r.tx_hash || ""), claimedAt: Number(r.claimed_at || 0) };
  }
  const allIds = [...idSet];
  if (allIds.length > lim) hasMore = true;
  const ids = allIds.slice(0, lim);

  let hadKvErr = false;
  let hadDbErr = false;
  let hasUnresolvedMissingKv = false;
  let synced = 0;

  if (ids.length) {
    const ph = ids.map(() => "?").join(",");
    const [allLocks, allClaims, kvOrds] = await Promise.all([
      db.prepare("SELECT order_id, state, baxs_ref, actual_cnh_fen, done_at, updated_at FROM cnh_locks WHERE order_id IN (" + ph + ")").bind(...ids).all(),
      db.prepare("SELECT order_id, net, tx_hash, claimed_at FROM cnh_tx_claims WHERE order_id IN (" + ph + ")").bind(...ids).all(),
      Promise.all(ids.map((id) => kv.get("cnh:o:" + id, "json").then((val) => ({ val, err: false })).catch(() => { hadKvErr = true; return { val: null, err: true }; })))
    ]);
    for (const l of (allLocks && allLocks.results) || []) {
      const id = String(l.order_id || "").trim().toUpperCase();
      if (id) lockMap[id] = l;
    }
    for (const c of (allClaims && allClaims.results) || []) {
      const id = String(c.order_id || "").trim().toUpperCase();
      if (id) claimMap[id] = { net: String(c.net || "ANUBIS").toUpperCase(), txHash: String(c.tx_hash || ""), claimedAt: Number(c.claimed_at || 0) };
    }

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const kvRes = kvOrds[i] || { val: null, err: true };
      const ord = kvRes.val;
      const lk = lockMap[id] || null;
      const cl = claimMap[id] || null;
      try {
        if (kvRes.err) continue;
        if (!ord || !ord.id) {
          const clAt0 = Math.max(0, Math.floor(Number((cl && cl.claimedAt) || (lk && lk.updated_at) || 0)));
          const ageMs = clAt0 > 0 ? Math.max(0, nowMs - clAt0) : MISSING_KV_EXPIRE_MS + 1;
          if (!CNH_LEGACY_TEST_IDS.has(id) && ageMs < KV_GRACE_MS) {
            // Cloudflare KV 跨节点最终一致性保护：10 分钟内读空不写占位行，留待下轮重试并标未完备
            hasUnresolvedMissingKv = true;
            continue;
          }
          const net0 = (cl && cl.net) || "ANUBIS";
          const tx0 = net0 === "ANUBIS" ? lc((cl && cl.txHash) || "") : String((cl && cl.txHash) || "");
          const missSt = CNH_LEGACY_TEST_IDS.has(id) ? "legacy_test" : (ageMs >= MISSING_KV_EXPIRE_MS ? "expired_kv" : "missing_kv");
          if (missSt === "missing_kv") hasUnresolvedMissingKv = true;
          await db.prepare(
            "INSERT INTO cnh_rev_ledger " +
            "(order_id, net, asset, deposit_addr, tx_hash, wallet, status, claim_day, done_day, claimed_at, done_at, actual_amt, credited_amt, vol_usd, fee_usd, baxs_fee_usd, cnh_net, updated_at) " +
            "VALUES (?, ?, ?, '', ?, '', ?, ?, '', ?, 0, 0, 0, 0, 0, 0, 0, ?) " +
            "ON CONFLICT(order_id) DO UPDATE SET " +
            "status = CASE WHEN cnh_rev_ledger.status IN ('missing_kv', 'expired_kv') THEN excluded.status ELSE cnh_rev_ledger.status END, " +
            "updated_at = CASE WHEN cnh_rev_ledger.status IN ('missing_kv', 'expired_kv') THEN excluded.updated_at ELSE cnh_rev_ledger.updated_at END"
          ).bind(
            id, net0, net0 === "ANUBIS" ? "DAI" : "USDT", tx0,
            missSt, clAt0 > 0 ? bjDay(clAt0) : "", clAt0, nowMs
          ).run();
          synced++;
          continue;
        }
        const merged = Object.assign({}, ord);
        if (cl && cl.txHash && !merged.txHash) merged.txHash = cl.txHash;
        if (cl && cl.net === "ANUBIS" && !merged.net) merged.net = "ANUBIS";
        if (cl && cl.net === "ANUBIS" && (merged.status === "pending_usdt" || merged.status === "paid_usdt")) {
          merged.status = "usdt_received";
          merged.chainVerified = true;
        }
        let forceStatus = false;
        if (lk) {
          if (lk.state === "done" || lk.state === "refunded" || lk.state === "cancelled") {
            merged.status = lk.state;
            if (lk.state === "done" && Number(lk.done_at) > 0) merged.doneAt = Number(lk.done_at);
            forceStatus = true; // cnh_locks 终态为最高权威，强制收敛防止死循环
          } else if (lk.state === "submitting" && merged.status === "usdt_received") {
            merged.status = "baxs_processing";
          } else if (lk.state === "unlocked" && merged.status === "baxs_processing") {
            const mNet = String(merged.net || (cl && cl.net) || "ANUBIS").toUpperCase();
            merged.status = mNet === "ANUBIS" ? ((merged.chainVerified || (cl && cl.txHash)) ? "usdt_received" : "pending_usdt") : "paid_usdt";
            forceStatus = true;
          }
          if (Number(lk.actual_cnh_fen) > 0) merged.actualCnh = Math.round(Number(lk.actual_cnh_fen)) / 100;
        }
        await upsertCnhRevOrder(db, merged, {
          txHash: (cl && cl.txHash) || merged.txHash || "",
          claimedAt: (cl && cl.claimedAt) || merged.txSubmittedAt || merged.createdAt || 0,
          doneAt: (lk && lk.state === "done" && Number(lk.done_at) > 0) ? Number(lk.done_at) : (merged.doneAt || 0),
          forceStatus
        });
        synced++;
      } catch (e) {
        hadDbErr = true;
      }
    }
  }

  // 检查库内是否仍残留任何尚未恢复的近 24h missing_kv（存在则禁止宣告 complete=true）
  if (!hasUnresolvedMissingKv) {
    try {
      const mRow = await db.prepare("SELECT COUNT(*) AS n FROM cnh_rev_ledger WHERE status = 'missing_kv'").first();
      if (Number((mRow && mRow.n) || 0) > 0) hasUnresolvedMissingKv = true;
    } catch (e) {
      hadDbErr = true;
    }
  }
  return { synced, hasMore, complete: !hadKvErr && !hadDbErr && !hasMore && !hasUnresolvedMissingKv, ok: !hadDbErr };
}

// 批量识别 Anubis 链上的 CNH 客户入金交易哈希（优先 D1 cnh_tx_claims 单批 <=80 参数，支持日均 3000+ 笔；KV cnh:tx:ANUBIS:<tx> 兜底小量未命中）
// 返回 { matched: Set<txHash>, complete: boolean }；complete=false 时调用方不得推进游标或冻结长期缓存
export async function lookupCnhAnubisTxs(db, kv, txHashes) {
  const uniq = [...new Set((txHashes || []).map(lc).filter(IS_TX_HASH))];
  const matched = new Set();
  if (!uniq.length) return { matched, complete: true };

  let d1Ok = false;
  if (db) {
    try {
      for (let i = 0; i < uniq.length; i += 80) {
        const chunk = uniq.slice(i, i + 80);
        const ph = chunk.map(() => "?").join(",");
        const res = await db.prepare(
          "SELECT tx_hash FROM cnh_tx_claims WHERE net = 'ANUBIS' AND tx_hash IN (" + ph + ")"
        ).bind(...chunk).all();
        for (const r of (res && res.results) || []) {
          const h = lc(r.tx_hash);
          if (IS_TX_HASH(h)) matched.add(h);
        }
      }
      d1Ok = true;
    } catch (e) {
      d1Ok = false;
    }
  }

  const rest = uniq.filter((h) => !matched.has(h));
  let kvOk = true;
  const didKvCheck = !!(kv && rest.length > 0 && (d1Ok ? rest.length <= 25 : rest.length <= 40));
  if (didKvCheck) {
    try {
      const vals = await Promise.all(rest.map((h) => kv.get("cnh:tx:ANUBIS:" + h).catch(() => "__ERR__")));
      vals.forEach((v, idx) => {
        if (v === "__ERR__") { kvOk = false; return; }
        if (v) matched.add(rest[idx]);
      });
    } catch (e) {
      kvOk = false;
    }
  }
  const complete = d1Ok ? (!didKvCheck || kvOk) : (!!kv && rest.length <= 40 && kvOk);
  return { matched, complete };
}

// 按北京完结日聚合最近 N 天的真实 CNH 净收入（仅统计 status='done' 的 1.7% 平台服务费；70 天分片防 D1 100 参数上限；精确 COUNT(DISTINCT wallet)）
export async function loadCnhDailyRevenue(db, kv, days) {
  const byDay = {};
  const live = { inFlightN: 0, inFlightDai: 0, inFlightVolUsd: 0, inFlightFeeUsd: 0 };
  if (!db) return { byDay, live, ok: false, complete: false };
  let syncComplete = false;
  try {
    await ensureCnhRevSchema(db);
    try {
      const sr = await syncMissingCnhRevRows(db, kv, 50);
      syncComplete = !!(sr && sr.complete);
    } catch (e) {
      syncComplete = false;
    }

    const dayList = [...new Set((days || []).filter((d) => typeof d === "string" && d >= CNH_REV_SINCE))];
    const dayChunks = [];
    for (let i = 0; i < dayList.length; i += 70) dayChunks.push(dayList.slice(i, i + 70));

    const [chunkResults, liveRow] = await Promise.all([
      Promise.all(dayChunks.map(async (chunk) => {
        const ph = chunk.map(() => "?").join(",");
        const [aggRes, payerRes] = await Promise.all([
          db.prepare(
            "SELECT done_day, COUNT(*) AS n, COUNT(DISTINCT CASE WHEN wallet != '' THEN wallet END) AS u, " +
            "SUM(fee_usd) AS fee_usd, SUM(vol_usd) AS vol_usd, SUM(cnh_net) AS cnh_total, SUM(baxs_fee_usd) AS baxs_fee_usd " +
            "FROM cnh_rev_ledger WHERE status = 'done' AND done_day IN (" + ph + ") GROUP BY done_day"
          ).bind(...chunk).all(),
          db.prepare(
            "SELECT DISTINCT done_day, wallet FROM cnh_rev_ledger " +
            "WHERE status = 'done' AND wallet != '' AND done_day IN (" + ph + ") LIMIT 5000"
          ).bind(...chunk).all()
        ]);
        return { agg: (aggRes && aggRes.results) || [], payers: (payerRes && payerRes.results) || [] };
      })),
      db.prepare(
        "SELECT COUNT(*) AS n, " +
        "COALESCE(SUM(CASE WHEN asset = 'DAI' THEN credited_amt ELSE 0 END), 0) AS dai_amt, " +
        "COALESCE(SUM(vol_usd), 0) AS vol_usd, " +
        "COALESCE(SUM(fee_usd), 0) AS fee_usd " +
        "FROM cnh_rev_ledger WHERE status IN ('usdt_received', 'baxs_processing') AND claimed_at >= ?"
      ).bind(JIT_RESERVE_FLOOR_MS).first()
    ]);

    const payersByDay = Object.create(null);
    for (const cr of chunkResults) {
      for (const pr of cr.payers) {
        const d = String(pr.done_day || ""), w = lc(pr.wallet);
        if (!d || !w) continue;
        const arr = payersByDay[d] || (payersByDay[d] = []);
        if (arr.length < 400) arr.push(w);
      }
      for (const r of cr.agg) {
        const d = String(r.done_day || "");
        if (!d) continue;
        const payers = payersByDay[d] || [];
        byDay[d] = {
          n: Number(r.n || 0),
          u: Math.max(Number(r.u || 0), payers.length),
          payers,
          feeUsd: round2(Number(r.fee_usd || 0)),
          volUsd: round2(Number(r.vol_usd || 0)),
          cnhTotal: round2(Number(r.cnh_total || 0)),
          baxsFeeUsd: round2(Number(r.baxs_fee_usd || 0))
        };
      }
    }
    if (liveRow) {
      live.inFlightN = Number(liveRow.n || 0);
      live.inFlightDai = round2(Number(liveRow.dai_amt || 0));
      live.inFlightVolUsd = round2(Number(liveRow.vol_usd || 0));
      live.inFlightFeeUsd = round2(Number(liveRow.fee_usd || 0));
    }
    return { byDay, live, ok: true, complete: syncComplete };
  } catch (e) {
    return { byDay, live, ok: false, complete: false };
  }
}

// 为 #/cnh/admin 履约台提供全量（不截断）D1 经营汇总：今日 & 累计成交额、人民币、1.7% 平台净收入与在途订单（自动排除 legacy_test / missing_kv / expired_kv）
export async function loadCnhAdminSummary(db, kv, nowMs) {
  const today = bjDay(nowMs || Date.now());
  const empty = {
    ok: false,
    complete: false,
    today,
    todayDone: 0,
    todayVolUsd: 0,
    todayCnh: 0,
    todayFeeUsd: 0,
    doneAll: 0,
    doneVolUsdAll: 0,
    doneCnhAll: 0,
    doneFeeUsdAll: 0,
    doneBaxsFeeAll: 0,
    inFlightN: 0,
    inFlightDai: 0,
    inFlightVolUsd: 0,
    inFlightFeeUsd: 0
  };
  if (!db) return empty;
  try {
    await ensureCnhRevSchema(db);
    let syncComplete = false;
    try {
      const sr = await syncMissingCnhRevRows(db, kv, 50, nowMs);
      syncComplete = !!(sr && sr.complete);
    } catch (e) {
      syncComplete = false;
    }
    const [allDone, todayDone, inFlight] = await Promise.all([
      db.prepare(
        "SELECT COUNT(*) AS n, COALESCE(SUM(vol_usd), 0) AS vol_usd, COALESCE(SUM(cnh_net), 0) AS cnh_net, " +
        "COALESCE(SUM(fee_usd), 0) AS fee_usd, COALESCE(SUM(baxs_fee_usd), 0) AS baxs_fee_usd " +
        "FROM cnh_rev_ledger WHERE status = 'done'"
      ).first(),
      db.prepare(
        "SELECT COUNT(*) AS n, COALESCE(SUM(vol_usd), 0) AS vol_usd, COALESCE(SUM(cnh_net), 0) AS cnh_net, " +
        "COALESCE(SUM(fee_usd), 0) AS fee_usd " +
        "FROM cnh_rev_ledger WHERE status = 'done' AND done_day = ?"
      ).bind(today).first(),
      db.prepare(
        "SELECT COUNT(*) AS n, " +
        "COALESCE(SUM(CASE WHEN asset = 'DAI' THEN credited_amt ELSE 0 END), 0) AS dai_amt, " +
        "COALESCE(SUM(vol_usd), 0) AS vol_usd, " +
        "COALESCE(SUM(fee_usd), 0) AS fee_usd " +
        "FROM cnh_rev_ledger WHERE status IN ('usdt_received', 'baxs_processing') AND claimed_at >= ?"
      ).bind(JIT_RESERVE_FLOOR_MS).first()
    ]);
    return {
      ok: true,
      complete: syncComplete,
      today,
      todayDone: Number((todayDone && todayDone.n) || 0),
      todayVolUsd: round2(Number((todayDone && todayDone.vol_usd) || 0)),
      todayCnh: round2(Number((todayDone && todayDone.cnh_net) || 0)),
      todayFeeUsd: round2(Number((todayDone && todayDone.fee_usd) || 0)),
      doneAll: Number((allDone && allDone.n) || 0),
      doneVolUsdAll: round2(Number((allDone && allDone.vol_usd) || 0)),
      doneCnhAll: round2(Number((allDone && allDone.cnh_net) || 0)),
      doneFeeUsdAll: round2(Number((allDone && allDone.fee_usd) || 0)),
      doneBaxsFeeAll: round2(Number((allDone && allDone.baxs_fee_usd) || 0)),
      inFlightN: Number((inFlight && inFlight.n) || 0),
      inFlightDai: round2(Number((inFlight && inFlight.dai_amt) || 0)),
      inFlightVolUsd: round2(Number((inFlight && inFlight.vol_usd) || 0)),
      inFlightFeeUsd: round2(Number((inFlight && inFlight.fee_usd) || 0))
    };
  } catch (e) {
    return empty;
  }
}

// 精准核算主收款钱包（0xedb9…1e6）中「尚未归集走的在途 CNH 客户本金」（DAI + AiLGNS + LGNS，全链路同块高快照 + fail-closed）：
//   1) 所有 V2 启用日（2026-12-20）之后的活跃在途 DAI 单（usdt_received / baxs_processing，无 72h 过期丢弃）永远排在近 2h 完结单（按 done_at）之前；
//   2) 超付差额 excessDai = max(0, actual_amt - credited_amt) 独立计入预留，即便 creditedAmt 切片全部 swept 也不释放；
//   3) 同时核算 ANUBIS 主钱包内处于在途态的 AiLGNS / LGNS 客户本金（不走 DAI Sweeper，须直接预留防止误转冷钱包）；
//   4) 支持传入固定区块号 opts.blockTag，与主钱包余额查询同块高原子快照，彻底消除跨块归集竞态；
//   5) limits() / isOrderSwept() ABI bool 异常、超 200 行/切片溢出或同步未完备时一律 fail-closed 置 ok=false，由调用方拦截全部冷钱包/分红建议。
export async function calcUnsweptCnhPrincipal(db, kv, rpcBatchFn, opts) {
  const o = opts || {};
  const nowMs = Number(o.nowMs) || Date.now();
  const recentDoneMinAt = Math.max(JIT_RESERVE_FLOOR_MS, nowMs - RECENT_DONE_WINDOW_MS);
  const blockTag = IS_HEX_BLOCK(o.blockTag) ? o.blockTag : (o.requireBlockTag ? null : "latest");
  const zeroFail = { pendingDai: 0, pendingAil: 0, pendingLgns: 0, pendingN: 0, pendingAilN: 0, pendingLgnsN: 0, ok: false };
  if (!db) return zeroFail;
  try {
    await ensureCnhRevSchema(db);
    let syncOk = false;
    try {
      const sr = await syncMissingCnhRevRows(db, kv, 50, nowMs);
      syncOk = !!(sr && sr.complete);
    } catch (e) {
      syncOk = false;
    }

    const [res, tokRes] = await Promise.all([
      db.prepare(
        "SELECT order_id, actual_amt, credited_amt, claimed_at, done_at, status FROM cnh_rev_ledger " +
        "WHERE net = 'ANUBIS' AND UPPER(asset) = 'DAI' AND (deposit_addr = '' OR deposit_addr = ?) " +
        "AND (actual_amt > 0 OR credited_amt > 0) " +
        "AND ((status IN ('usdt_received', 'baxs_processing') AND claimed_at >= ?) " +
        "  OR (status = 'done' AND COALESCE(NULLIF(done_at, 0), claimed_at) >= ?)) " +
        "ORDER BY CASE WHEN status = 'done' THEN 1 ELSE 0 END ASC, claimed_at DESC LIMIT ?"
      ).bind(CNH_TREASURY, JIT_RESERVE_FLOOR_MS, recentDoneMinAt, UNSWEPT_MAX_ROWS + 1).all(),
      db.prepare(
        "SELECT UPPER(asset) AS a, COUNT(*) AS n, COALESCE(SUM(CASE WHEN actual_amt > credited_amt THEN actual_amt ELSE credited_amt END), 0) AS amt " +
        "FROM cnh_rev_ledger " +
        "WHERE net = 'ANUBIS' AND UPPER(asset) IN ('AILGNS', 'LGNS') AND (deposit_addr = '' OR deposit_addr = ?) " +
        "AND status IN ('usdt_received', 'baxs_processing') AND claimed_at >= ? GROUP BY UPPER(asset)"
      ).bind(CNH_TREASURY, JIT_RESERVE_FLOOR_MS).all()
    ]);

    let pendingAil = 0, pendingAilN = 0, pendingLgns = 0, pendingLgnsN = 0;
    for (const tr of (tokRes && tokRes.results) || []) {
      if (tr.a === "AILGNS") { pendingAil = Math.round(Number(tr.amt || 0) * 1e4) / 1e4; pendingAilN = Number(tr.n || 0); }
      else if (tr.a === "LGNS") { pendingLgns = round2(Number(tr.amt || 0)); pendingLgnsN = Number(tr.n || 0); }
    }

    const allRows = (res && res.results) || [];
    if (!allRows.length) {
      return { pendingDai: 0, pendingAil, pendingLgns, pendingN: 0, pendingAilN, pendingLgnsN, ok: syncOk && !!blockTag };
    }

    const overflowed = allRows.length > UNSWEPT_MAX_ROWS;
    const rows = overflowed ? allRows.slice(0, UNSWEPT_MAX_ROWS) : allRows;

    // 溢出保护：超过 200 行时对超出上限的在途单与近 2h 完结单均按全额保守计入
    let overflowDai = 0;
    let overflowN = 0;
    if (overflowed) {
      const ov = await db.prepare(
        "SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN actual_amt > credited_amt THEN actual_amt ELSE credited_amt END), 0) AS amt FROM (" +
        "  SELECT actual_amt, credited_amt FROM cnh_rev_ledger " +
        "  WHERE net = 'ANUBIS' AND UPPER(asset) = 'DAI' AND (deposit_addr = '' OR deposit_addr = ?) " +
        "  AND (actual_amt > 0 OR credited_amt > 0) " +
        "  AND ((status IN ('usdt_received', 'baxs_processing') AND claimed_at >= ?) " +
        "    OR (status = 'done' AND COALESCE(NULLIF(done_at, 0), claimed_at) >= ?)) " +
        "  ORDER BY CASE WHEN status = 'done' THEN 1 ELSE 0 END ASC, claimed_at DESC LIMIT -1 OFFSET ?" +
        ") sub"
      ).bind(CNH_TREASURY, JIT_RESERVE_FLOOR_MS, recentDoneMinAt, UNSWEPT_MAX_ROWS).first();
      overflowDai = Number((ov && ov.amt) || 0);
      overflowN = Number((ov && ov.n) || 0);
    }

    const conservativeFallback = () => {
      let fbDai = overflowDai;
      let fbN = overflowN;
      for (const r of rows) {
        const amt = Math.max(Number(r.actual_amt || 0), Number(r.credited_amt || 0));
        const effDone = Number(r.done_at || 0) || Number(r.claimed_at || 0);
        if (r.status !== "done" || (nowMs - effDone) <= FALLBACK_DONE_WINDOW_MS) {
          if (amt > 0) { fbDai += amt; fbN++; }
        }
      }
      return { pendingDai: round2(fbDai), pendingAil, pendingLgns, pendingN: fbN, pendingAilN, pendingLgnsN, ok: false };
    };

    if (typeof rpcBatchFn !== "function" || !blockTag) return conservativeFallback();

    let maxSingleDai = 0;
    let limitsOk = false;
    try {
      const limGot = await rpcBatchFn([{ jsonrpc: "2.0", id: 0, method: "eth_call", params: [{ to: CNH_SWEEPER_V2, data: SEL_SWEEPER_LIMITS }, blockTag] }]);
      const limHex = limGot && limGot[0];
      if (typeof limHex === "string" && /^0x[0-9a-fA-F]{128,}$/.test(limHex)) {
        const msWei = BigInt("0x" + limHex.slice(2, 66));
        const msDai = Number(msWei / 1000000000000000000n);
        if (msDai >= 10 && msDai <= 100000) {
          maxSingleDai = msDai;
          limitsOk = true;
        }
      }
    } catch (e) {
      limitsOk = false;
    }
    if (!limitsOk) return conservativeFallback();

    const checks = [];
    let sliceOverflow = false;
    const perOrder = rows.map((r) => {
      const actualAmt = Math.max(Number(r.actual_amt || 0), Number(r.credited_amt || 0));
      const creditedAmt = Number(r.credited_amt || 0);
      const slices = planOrderSlices(r.order_id, creditedAmt, maxSingleDai);
      const excessDai = Math.max(0, round6(actualAmt - creditedAmt));
      const effDoneAt = Number(r.done_at || 0) || Number(r.claimed_at || 0);
      const isSliceOv = slices === null;
      if (isSliceOv) sliceOverflow = true;
      const item = {
        orderId: r.order_id,
        status: r.status,
        claimedAt: Number(r.claimed_at || 0),
        effDoneAt,
        actualAmt,
        slices: Array.isArray(slices) ? slices : [],
        isSliceOv,
        excessDai
      };
      item.slices.forEach((sl) => {
        checks.push({ item, sl, callId: checks.length });
      });
      return item;
    });

    const sweptFlags = new Map();
    let rpcOk = true;
    if (checks.length) {
      try {
        for (let i = 0; i < checks.length; i += 40) {
          const chunk = checks.slice(i, i + 40);
          const calls = chunk.map((ch, idx) => ({
            jsonrpc: "2.0",
            id: idx,
            method: "eth_call",
            params: [{ to: CNH_SWEEPER_V2, data: SEL_IS_ORDER_SWEPT + ch.sl.keyBytes32.slice(2) }, blockTag]
          }));
          const got = await rpcBatchFn(calls);
          let chunkOk = true;
          chunk.forEach((ch, idx) => {
            const parsed = parseAbiBoolWord(got && got[idx]);
            if (parsed === null) { chunkOk = false; return; }
            sweptFlags.set(ch.callId, parsed);
          });
          if (!chunkOk) rpcOk = false;
        }
      } catch (e) {
        rpcOk = false;
      }
    }

    let pendingDai = overflowDai;
    let pendingN = overflowN;
    let callIdx = 0;
    for (const item of perOrder) {
      if (item.isSliceOv || (!item.slices.length && item.status !== "done")) {
        if (item.status !== "done" || (nowMs - item.effDoneAt) <= FALLBACK_DONE_WINDOW_MS) {
          pendingDai += item.actualAmt;
          pendingN++;
        }
        continue;
      }
      let ordUnswept = 0;
      for (const sl of item.slices) {
        const flag = sweptFlags.get(callIdx);
        callIdx++;
        if (flag === true) continue;
        if (flag === false) {
          ordUnswept += sl.amtDai;
        } else if (item.status !== "done" || (nowMs - item.effDoneAt) <= FALLBACK_DONE_WINDOW_MS) {
          ordUnswept += sl.amtDai;
        }
      }
      // 超付差额 excessDai 不会由 Sweeper 按 creditedAmt 归集走，只要订单在预留窗口内均独立保留，绝不因切片 swept 而消失！
      const totalOrdPending = ordUnswept + (item.excessDai > 0 ? item.excessDai : 0);
      if (totalOrdPending > 0) {
        pendingDai += totalOrdPending;
        pendingN++;
      }
    }
    return {
      pendingDai: round2(pendingDai),
      pendingAil,
      pendingLgns,
      pendingN,
      pendingAilN,
      pendingLgnsN,
      ok: syncOk && limitsOk && rpcOk && !overflowed && !sliceOverflow
    };
  } catch (e) {
    return zeroFail;
  }
}
