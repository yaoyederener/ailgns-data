// 🤝 撮合 LP v2 核心配置与纯数学引擎（三币分期拼车 · 满额统一发车 · 满 30 天默认自动续期 · 每 3 天统一结算/撤出）
// 纯普通 EOA 专户直连官方 HelixRouter / GaugeLPManager / Turbine，零自定义托管合约，全链路链上回执核验。
import { keccak256 } from "./evmsig.js";

function hexBytes(b) {
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s;
}
export function payoutOrderId(payoutId) {
  const id = String(payoutId || "").trim();
  if (!id) return "";
  return "0x" + hexBytes(keccak256(new TextEncoder().encode("AILGNS_LPMATCH_PAYOUT_V2:" + id)));
}
export function refundOrderId(entryId) {
  const id = String(entryId || "").trim();
  if (!id) return "";
  return "0x" + hexBytes(keccak256(new TextEncoder().encode("AILGNS_LPMATCH_REFUND_V2:" + id)));
}

export const LPMATCH = {
  chainId: 6714,
  owner: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6",
  defaultVault: "0x5b4946b040d1cc4730a54949c51bbdb622258389",
  defaultVaultDomain: "官方撮合地址.ailgns",
  // 净收益 541 分配（2026-12-11 升级）：AiLGNS 端 50%（0 平台抽成）/ 对方单币端（gLGNS 或 LGNS）40% / 平台 10%
  ailSideBps: 5000,
  tokBSideBps: 4000,
  platBps: 1000,
  // 兼容旧字段名
  custBps: 4000,
  leadBps: 5000,
  // 涡轮与周转成本先扣比例（基点：600 = 6.0%，范围 2.5% ~ 10.0%；按链上实测官方涡轮 2.5% 激活费 + 卖回 DAI 真实卖税与滑点核定）
  defaultRecoupBps: 600,
  minRecoupBps: 250,
  maxRecoupBps: 1000,
  // 默认最少锁定期（天）与统一结算周期（天）
  defaultLockDays: 30,
  minLockDays: 7,
  maxLockDays: 365,
  defaultSettleDays: 3,
  minSettleDays: 1,
  maxSettleDays: 30,
  // 每期 3 天周期 = 2 天拼车倒计时收单 + 1 天统一处理期（停收新单、对账核验 & 受理发车前退款）
  defaultCountdownDays: 2,
  minCountdownDays: 0.1,
  maxCountdownDays: 30,
  defaultProcessDays: 1,
  minProcessDays: 0,
  maxProcessDays: 7,
  // 跨池自动撮合优先级：lgns_first（优先配对热门 LGNS，余量自动补高息 gLGNS）| apr_first（优先高息 gLGNS）
  defaultMatchPriority: "lgns_first",
  // 拼车单笔最低参与（DAI 等值）与整期发车单边最低（DAI 等值，双边 ≥ 110 DAI 稳过官方 Gauge 100 DAI 门槛）
  minEntryDai: 10,
  minLaunchSideDai: 55,
  // 全员默认自动复投门槛（满 0.005 AiLGNS 自动 0 Gas 复投拼车；不足继续累加；单批最多处理 12 位客户防 Workers 子请求超限）
  autoReinvestMinAil: 0.005,
  autoReinvestMinMicro: 5000,
  autoReinvestChunkLimit: 12,
  // 单笔份额发车前最多允许退款/撤销来回切换次数（防客户或脚本高频反复刷单）
  maxRefundToggles: 5,
  refundToggleCooldownMs: 15000,
  refundLockTtlSec: 180,
  // 兼容旧字段名
  minSideDai: 10,
  tokens: {
    dai:    { addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", sym: "DAI",    dec: 18 },
    ailgns: { addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", sym: "AiLGNS", dec: 18 },
    glgns:  { addr: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", sym: "gLGNS",  dec: 18 },
    lgns:   { addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", sym: "LGNS",   dec: 9  }
  },
  contracts: {
    pairDai:  "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0",
    router:   "0x0527935979d10685b8571fa02a8dedbd6f3024e3",
    gaugeMgr: "0x5ddc8a13eabda89593beb885ab8b2afda26a3587",
    turbine:  "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad",
    lfeo:     "0xa4e3622098723a9b9f1fa61b3033c20cc98f3274"
  },
  // Anubis 主网链上实证事件签名（用于分池、按窗口精准归因领息与涡轮解锁）
  topics: {
    gaugeClaimed:     "0x693a32817c645380cf5c71b9503bd14fe41b7bba336e91dbd4adbcbb298ac7af",
    turbineActivated: "0xacaa259a17211f2c464e051f86e9a8b4fccdd520290cc654066eb91e6d23359a",
    turbineUnlocked:  "0x637020ebb8ccbf14c8f25e1eedb5607bdfdea103007688b670c190a0dc5b29ce"
  },
  // 两个官方高息池均以 AiLGNS 为 token0，gLGNS / LGNS 为 token1
  pools: {
    glgns: {
      id: "glgns",
      name: "AiLGNS / gLGNS",
      pair: "0xbfaae809c1803ec4ae73a506309b3036c48d65a8",
      tokB: "glgns",
      tokBSym: "gLGNS",
      tokBDec: 18
    },
    lgns: {
      id: "lgns",
      name: "AiLGNS / LGNS",
      pair: "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2",
      tokB: "lgns",
      tokBSym: "LGNS",
      tokBDec: 9
    }
  }
};

const r6 = (v) => Math.floor((Number(v) || 0) * 1e6 + 1e-9) / 1e6;
const c6 = (v) => Math.ceil((Number(v) || 0) * 1e6 - 1e-9) / 1e6;
const toBi = (v) => { try { const b = BigInt(v || "0"); return b > 0n ? b : 0n; } catch (e) { return 0n; } };

function resolveBatchFromMap(batchMap, batchId) {
  if (!batchMap || !batchId) return null;
  const bid = String(batchId);
  if (batchMap instanceof Map) return batchMap.get(bid) || batchMap.get(batchId) || null;
  return batchMap[bid] || null;
}

function overlapWindowMs(segStartMs, segEndMs, winStartMs, winEndMs) {
  const s = Math.max(Number(segStartMs) || 0, Number(winStartMs) || 0);
  const e = Math.min(Number(segEndMs) || 0, Number(winEndMs) || 0);
  return e > s ? Math.floor(e - s) : 0;
}

/**
 * 计算单笔份额在领息时间窗 [windowStartMs, windowEndMs] 内的精确 LP·毫秒 权重（纯 BigInt）：
 *   - 发车晚于 windowEndMs 的期次权重严格为 0n（绝不抢分未参与时段的收益）；
 *   - 支持常规在押份额、已记录 lpSegments 的部分/全额退出份额。
 */
function parseStrictUintBi(val, label, allowEmpty) {
  if (val === undefined || val === null || val === "") {
    if (allowEmpty) return 0n;
    throw new Error("INVALID_LP_AMOUNT: " + label + " 缺少有效非负整数");
  }
  if (typeof val === "bigint") {
    if (val < 0n) throw new Error("INVALID_LP_AMOUNT: " + label + " 不能为负数");
    return val;
  }
  if (typeof val === "number") {
    if (!Number.isSafeInteger(val) || val < 0) {
      throw new Error("INVALID_LP_AMOUNT: " + label + " 数值非法或超出安全整数范围");
    }
    return BigInt(val);
  }
  const s = String(val).trim();
  if (!/^[0-9]+$/.test(s)) {
    throw new Error("INVALID_LP_AMOUNT: " + label + " 格式非法(" + s + ")");
  }
  return BigInt(s);
}

function parseStrictPositiveMs(val, label) {
  if (typeof val === "number") {
    if (!Number.isSafeInteger(val) || val <= 0) {
      throw new Error("INVALID_LP_SEGMENTS: " + label + " 时间戳非法");
    }
    return val;
  }
  if (typeof val === "string" && /^[0-9]+$/.test(val.trim())) {
    const n = Number(val.trim());
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  throw new Error("INVALID_LP_SEGMENTS: " + label + " 时间戳格式非法");
}

export function entryWeightInWindow(entry, batch, windowStartMs, windowEndMs) {
  if (!entry) return 0n;
  const ws = Number(windowStartMs) || 0;
  const we = Number(windowEndMs) || 0;
  if (!(we > ws)) return 0n;
  const btStart = Number(batch && batch.launchedAt) || 0;
  if (!(btStart > 0) || btStart >= we) return 0n;

  const btClosedAt = (batch && batch.status === "closed" && batch.closedAt !== undefined && batch.closedAt !== null && batch.closedAt !== "")
    ? parseStrictPositiveMs(batch.closedAt, "期次 " + String(batch.id || "") + " closedAt")
    : 0;
  const btEnd = btClosedAt > 0 ? Math.min(we, btClosedAt) : we;
  const entryExAt = (entry.status === "exited" && entry.exitedAt !== undefined && entry.exitedAt !== null && entry.exitedAt !== "")
    ? parseStrictPositiveMs(entry.exitedAt, "份额 " + String(entry.id || "") + " exitedAt")
    : 0;
  const effectiveEnd = entryExAt > 0 ? Math.min(btEnd, entryExAt) : btEnd;
  let totalWeight = 0n;

  if (Array.isArray(entry.lpSegments) && entry.lpSegments.length > 0) {
    let lastToMs = btStart;
    for (const seg of entry.lpSegments) {
      if (!seg) continue;
      const lp = parseStrictUintBi(seg.lp, "份额 " + String(entry.id || "") + " lpSegments.lp", false);
      const rawFrom = parseStrictPositiveMs(seg.fromMs, "份额 " + String(entry.id || "") + " lpSegments.fromMs");
      const rawTo = parseStrictPositiveMs(seg.toMs, "份额 " + String(entry.id || "") + " lpSegments.toMs");
      if (!(rawTo > rawFrom)) {
        throw new Error("INVALID_LP_SEGMENTS: 份额 " + String(entry.id || "") + " 存在非法时间区间");
      }
      if (rawFrom < lastToMs) throw new Error("INVALID_LP_SEGMENTS: 份额 " + String(entry.id || "") + " 存在重叠或乱序的 lpSegments");
      const sf = Math.max(btStart, rawFrom);
      const st = Math.min(effectiveEnd, rawTo);
      lastToMs = rawTo;
      if (lp > 0n && st > sf) {
        const ov = overlapWindowMs(sf, st, ws, we);
        if (ov > 0) totalWeight += lp * BigInt(ov);
      }
    }
    const liveLp = parseStrictUintBi(entry.lpShares, "份额 " + String(entry.id || "") + " lpShares", true);
    if (liveLp > 0n && entry.status !== "exited") {
      const segStart = (entry.lpSegStartMs !== undefined && entry.lpSegStartMs !== null && entry.lpSegStartMs !== "")
        ? parseStrictPositiveMs(entry.lpSegStartMs, "份额 " + String(entry.id || "") + " lpSegStartMs")
        : lastToMs;
      const tailFrom = Math.max(segStart, lastToMs, btStart);
      if (effectiveEnd > tailFrom) {
        const ov = overlapWindowMs(tailFrom, effectiveEnd, ws, we);
        if (ov > 0) totalWeight += liveLp * BigInt(ov);
      }
    }
    return totalWeight;
  }

  if (entry.status === "exited") {
    const exAt = entryExAt || btClosedAt;
    const rawPre = (entry.preExitLpShares !== undefined && entry.preExitLpShares !== null && entry.preExitLpShares !== "")
      ? entry.preExitLpShares
      : entry.initialLpShares;
    const preLp = parseStrictUintBi(rawPre, "份额 " + String(entry.id || "") + " preExitLpShares", true);
    if (preLp > 0n && !(exAt > 0)) {
      throw new Error("INVALID_LP_SEGMENTS: 已退出份额 " + String(entry.id || "") + " 持有正额历史 LP 却缺少合法退出时间 exitedAt/closedAt");
    }
    if (preLp > 0n && exAt > ws) {
      const ov = overlapWindowMs(btStart, Math.min(exAt, btEnd), ws, we);
      if (ov > 0) totalWeight += preLp * BigInt(ov);
    }
    return totalWeight;
  }

  const curLp = parseStrictUintBi(entry.lpShares, "份额 " + String(entry.id || "") + " lpShares", true);
  if (curLp <= 0n) return 0n;
  const ov = overlapWindowMs(btStart, effectiveEnd, ws, we);
  return ov > 0 ? (curLp * BigInt(ov)) : 0n;
}

/**
 * 单池统一结算（v2 强制单池隔离 + 时间窗 LP·ms 加权 + 纯 BigInt 微单位 10^6 精确守恒）：
 *   1. 硬禁止不同 poolId（如 9 位 LGNS 与 18 位 gLGNS）LP 份额直接相加！
 *   2. 按 [windowStartMs, windowEndMs] 内每个期次真实在池时长 × 池内 lpShares 加权分账。
 *   3. 严格整数恒等式：recoupMicro + ailSideMicro + tokBSideMicro + platMicro === grossMicro（零漂移、零透支）。
 */
export function splitBatchSettlement(grossAil, recoupBps, activeEntries, opts) {
  const o = (opts && typeof opts === "object") ? opts : {};
  let grossMicro = 0n;
  if (o.grossMicro !== undefined && o.grossMicro !== null) {
    grossMicro = toBi(o.grossMicro);
  } else if (o.grossWei !== undefined && o.grossWei !== null) {
    grossMicro = toBi(o.grossWei) / (10n ** 12n);
  } else {
    const gm = toMicro(grossAil);
    grossMicro = gm !== null ? gm : BigInt(Math.floor(Math.max(0, Number(grossAil) || 0) * 1e6 + 1e-9));
  }
  if (grossMicro < 0n) grossMicro = 0n;
  const bps = Math.max(LPMATCH.minRecoupBps, Math.min(LPMATCH.maxRecoupBps, Math.round(Number(recoupBps) || LPMATCH.defaultRecoupBps)));
  let recoupMicro = 0n;
  if (o.fixedRecoupMicro !== undefined && o.fixedRecoupMicro !== null) {
    recoupMicro = toBi(o.fixedRecoupMicro);
    if (recoupMicro > grossMicro) recoupMicro = grossMicro;
  } else {
    const rawRecoupM = (grossMicro * BigInt(bps) + 9999n) / 10000n;
    recoupMicro = rawRecoupM > grossMicro ? grossMicro : rawRecoupM;
  }
  const netMicro = grossMicro - recoupMicro;

  const ailCapMicro = (netMicro * BigInt(LPMATCH.ailSideBps)) / 10000n;
  const tokBCapMicro = (netMicro * BigInt(LPMATCH.tokBSideBps)) / 10000n;

  const batchMap = o.batchMap || null;
  const expectedPool = o.expectedPoolId ? String(o.expectedPoolId).toLowerCase() : "";
  if (expectedPool && expectedPool !== "lgns" && expectedPool !== "glgns") {
    throw new Error("INVALID_POOL_ID: 非法单池标识 " + expectedPool);
  }

  const hasWindow = Number(o.windowStartMs) > 0 && Number(o.windowEndMs) > Number(o.windowStartMs);
  if (o.requireWindow !== false && !hasWindow) {
    throw new Error("SETTLE_WINDOW_REQUIRED: 缺少合法领息时间窗 [windowStartMs, windowEndMs]，拒绝无时窗盲分");
  }
  if (hasWindow && !batchMap) {
    throw new Error("SETTLE_BATCH_MAP_REQUIRED: 启用时间窗加权结算时必须提供 batchMap");
  }

  const distinctPools = new Set();
  const seenEntryIds = new Set();
  const ailList = [];
  const bList = [];
  for (const e of (activeEntries || [])) {
    if (!e || (e.side !== "ail" && e.side !== "tokB")) continue;
    if (!e.id) throw new Error("INVALID_ENTRY_ID: 参与结算的份额缺少主键 id");
    const eidStr = String(e.id);
    if (seenEntryIds.has(eidStr)) {
      throw new Error("DUPLICATE_ENTRY_ID: 结算输入包含重复份额主键 " + eidStr);
    }
    seenEntryIds.add(eidStr);
    const bt = resolveBatchFromMap(batchMap, e.batchId);
    if (hasWindow) {
      if (!bt) {
        throw new Error("MISSING_ENTRY_BATCH: 份额 " + eidStr + " 所属期次 " + String(e.batchId || "") + " 不在期次表中，禁止静默零权跳过");
      }
      const btLaunch = Number(bt.launchedAt);
      if (!Number.isSafeInteger(btLaunch) || btLaunch <= 0) {
        throw new Error("INVALID_BATCH_LAUNCHED_AT: 期次 " + String(bt.id || e.batchId || "") + " 缺少合法正整数发车时间 launchedAt");
      }
    }
    const ePool = String(e.poolId || "").toLowerCase();
    const bPool = String((bt && bt.poolId) || "").toLowerCase();
    if (ePool && bPool && ePool !== bPool) {
      throw new Error("ENTRY_BATCH_POOL_MISMATCH: 份额 " + String(e.id || "") + " 的 poolId(" + ePool + ") 与所属期次(" + bPool + ")不一致");
    }
    const ep = ePool || bPool;
    if (!ep || (ep !== "lgns" && ep !== "glgns")) {
      throw new Error("ENTRY_POOL_UNKNOWN: 份额 " + String(e.id || "") + " 缺少合法 poolId");
    }
    if (expectedPool && ep !== expectedPool) {
      throw new Error("MIXED_POOL_FORBIDDEN: 严禁跨池混算（预期池 " + expectedPool + "，混入 " + ep + " 份额 " + String(e.id || "") + "）");
    }
    distinctPools.add(ep);
    if (distinctPools.size > 1) {
      throw new Error("MIXED_POOL_FORBIDDEN: 严禁将不同池子（LGNS 与 gLGNS）的 LP 份额直接相加分账！");
    }
    const w = hasWindow ? entryWeightInWindow(e, bt, o.windowStartMs, o.windowEndMs) : toBi(e.lpShares);
    if (w <= 0n) continue;
    if (e.side === "ail") ailList.push({ e, w, poolId: ep });
    else bList.push({ e, w, poolId: ep });
  }

  if (grossMicro > 0n && (!ailList.length || !bList.length)) {
    throw new Error("NO_ELIGIBLE_BATCH_IN_WINDOW: 所选池子在领息时间窗内无双边有效在池份额，已熔断拒绝分账");
  }

  const byBatchMicro = {};
  function addBatchStat(batchId, poolId, side, shareMicro) {
    const bid = String(batchId || "");
    if (!byBatchMicro[bid]) byBatchMicro[bid] = { batchId: bid, poolId, ailMicro: 0n, tokBMicro: 0n, totalMicro: 0n, entryCount: 0 };
    if (side === "ail") byBatchMicro[bid].ailMicro += shareMicro;
    else byBatchMicro[bid].tokBMicro += shareMicro;
    byBatchMicro[bid].totalMicro += shareMicro;
    byBatchMicro[bid].entryCount += 1;
  }

  function allocSide(list, capMicro) {
    let sumW = 0n;
    for (const item of list) sumW += item.w;
    if (sumW <= 0n || capMicro <= 0n) return { totalMicro: 0n, total: 0, allocs: [] };
    let usedMicro = 0n;
    const allocs = [];
    for (const item of list) {
      const e = item.e;
      const shareMicro = (capMicro * item.w) / sumW;
      if (shareMicro > 0n) {
        usedMicro += shareMicro;
        addBatchStat(e.batchId, item.poolId, e.side, shareMicro);
        allocs.push({
          entryId: e.id,
          batchId: e.batchId,
          poolId: item.poolId,
          side: e.side,
          user: String(e.user || "").toLowerCase(),
          amtMicro: shareMicro.toString(),
          amt: microToNum(shareMicro)
        });
      }
    }
    return { totalMicro: usedMicro, total: microToNum(usedMicro), allocs };
  }

  const left = allocSide(ailList, ailCapMicro);
  const right = allocSide(bList, tokBCapMicro);
  // 平台余量严格采用整数减法确定，保证 recoupMicro + left + right + platMicro === grossMicro！
  const platMicro = netMicro - left.totalMicro - right.totalMicro;
  const custMicro = left.totalMicro + right.totalMicro;
  if (recoupMicro + left.totalMicro + right.totalMicro + platMicro !== grossMicro || platMicro < 0n) {
    throw new Error("SETTLE_CONSERVATION_ASSERT_FAIL: 单池分账整数守恒校验失败");
  }

  const byBatch = {};
  for (const [bid, st] of Object.entries(byBatchMicro)) {
    byBatch[bid] = {
      batchId: bid,
      poolId: st.poolId,
      ailMicro: st.ailMicro.toString(),
      tokBMicro: st.tokBMicro.toString(),
      totalMicro: st.totalMicro.toString(),
      ailAil: microToNum(st.ailMicro),
      tokBAil: microToNum(st.tokBMicro),
      totalAil: microToNum(st.totalMicro),
      entryCount: st.entryCount
    };
  }

  return {
    poolId: expectedPool || (distinctPools.size === 1 ? Array.from(distinctPools)[0] : ""),
    windowStartMs: hasWindow ? Number(o.windowStartMs) : 0,
    windowEndMs: hasWindow ? Number(o.windowEndMs) : 0,
    grossMicro: grossMicro.toString(),
    recoupMicro: recoupMicro.toString(),
    netMicro: netMicro.toString(),
    ailSideMicro: left.totalMicro.toString(),
    tokBSideMicro: right.totalMicro.toString(),
    platMicro: platMicro.toString(),
    grossAil: microToNum(grossMicro),
    recoupBps: bps,
    recoupAil: microToNum(recoupMicro),
    netAil: microToNum(netMicro),
    ailSideTotal: left.total,
    tokBSideTotal: right.total,
    // 兼容旧统计字段
    custTotal: microToNum(custMicro),
    leadTotal: left.total,
    platTotal: microToNum(platMicro),
    entryCount: left.allocs.length + right.allocs.length,
    allocs: left.allocs.concat(right.allocs),
    byBatch
  };
}

/**
 * 多切片分池按时窗精确结算引擎：
 *   - 每一片 slice 对应链上实证的单一 Gauge.claim(pair) 收益（单 poolId + 精确 [windowStartMs, windowEndMs]）；
 *   - 严格校验 Σ(slice.amountWei) === grossWei（误差 0 wei），各片独立调用 splitBatchSettlement，严禁跨池相加 LP；
 *   - 最终按 entryId 纯 BigInt 汇总 allocs，并强验总守恒 recoupMicro + ailSideMicro + tokBSideMicro + platMicro === grossMicro！
 */
export function splitMultiSliceSettlement(grossWei, recoupBps, allEntries, batches, slices) {
  const grossW = toBi(grossWei);
  if (grossW <= 0n) throw new Error("INVALID_GROSS_WEI: 解锁金额必须大于 0");
  if (!Array.isArray(slices) || !slices.length) throw new Error("EMPTY_SETTLE_SLICES: 缺少链上领息切片明细");

  const batchMap = new Map();
  for (const bt of (Array.isArray(batches) ? batches : [])) {
    if (!bt || !bt.id) continue;
    const bid = String(bt.id);
    if (batchMap.has(bid)) {
      throw new Error("DUPLICATE_BATCH_ID: 期次表存在重复期次编号 " + bid);
    }
    batchMap.set(bid, bt);
  }
  const seenAllEntryIds = new Set();
  const validatedPoolEntries = { lgns: [], glgns: [] };
  for (const e of (Array.isArray(allEntries) ? allEntries : [])) {
    if (!e) continue;
    const isEligibleStatus = e.status === "active" || e.status === "exit_requested" || e.status === "exited";
    const isEligibleSide = e.side === "ail" || e.side === "tokB";
    if (!e.id) {
      if (isEligibleStatus && isEligibleSide) {
        throw new Error("INVALID_ENTRY_ID: 多切片分账输入存在缺少主键 id 的在池/已退出份额");
      }
      continue;
    }
    const eidStr = String(e.id);
    if (seenAllEntryIds.has(eidStr)) {
      throw new Error("DUPLICATE_ENTRY_ID: 多切片分账输入份额表存在重复主键 " + eidStr);
    }
    seenAllEntryIds.add(eidStr);
    if (!isEligibleStatus || !isEligibleSide) continue;
    // Astra B1：在按池过滤之前先强验每笔已上池/已退出份额的所属期次、发车时间与池子归属，绝不因缺期次而静默跳过！
    const bt = batchMap.get(String(e.batchId || ""));
    if (!bt) {
      throw new Error("MISSING_ENTRY_BATCH: 份额 " + eidStr + " 所属期次 " + String(e.batchId || "") + " 缺失，禁止静默跳过");
    }
    const btLaunch = Number(bt.launchedAt);
    if (!Number.isSafeInteger(btLaunch) || btLaunch <= 0) {
      throw new Error("INVALID_BATCH_LAUNCHED_AT: 期次 " + String(bt.id || e.batchId || "") + " 缺少合法发车时间 launchedAt");
    }
    const ePool = String(e.poolId || "").toLowerCase();
    const bPool = String(bt.poolId || "").toLowerCase();
    if (ePool && bPool && ePool !== bPool) {
      throw new Error("ENTRY_BATCH_POOL_MISMATCH: 份额 " + eidStr + " 的 poolId(" + ePool + ") 与所属期次(" + bPool + ")不一致");
    }
    const ep = ePool || bPool;
    if (ep !== "lgns" && ep !== "glgns") {
      throw new Error("ENTRY_POOL_UNKNOWN: 份额 " + eidStr + " 缺少合法单池归属");
    }
    validatedPoolEntries[ep].push(e);
  }

  let sumSliceWei = 0n;
  const normSlices = slices.map((sl, idx) => {
    const pid = String((sl && sl.poolId) || "").toLowerCase();
    if (pid !== "lgns" && pid !== "glgns") {
      throw new Error("INVALID_SLICE_POOL: 第 " + (idx + 1) + " 片领息缺少合法池子标识");
    }
    const amtW = toBi(sl && sl.amountWei);
    if (amtW <= 0n) throw new Error("INVALID_SLICE_AMOUNT: 第 " + (idx + 1) + " 片领息金额必须大于 0");
    const ws = Number(sl && sl.windowStartMs) || 0;
    const we = Number(sl && sl.windowEndMs) || 0;
    if (!(ws > 0 && we > ws)) {
      throw new Error("INVALID_SLICE_WINDOW: 第 " + (idx + 1) + " 片领息时间窗非法");
    }
    sumSliceWei += amtW;
    return {
      claimTx: String((sl && sl.claimTx) || "").toLowerCase(),
      lockId: sl && sl.lockId !== undefined ? String(sl.lockId) : "",
      poolId: pid,
      amountWei: amtW,
      windowStartMs: ws,
      windowEndMs: we
    };
  });
  if (sumSliceWei !== grossW) {
    throw new Error("SLICE_WEI_MISMATCH: 领息切片总额(" + sumSliceWei.toString() + ") !== 解锁实收(" + grossW.toString() + ")");
  }

  const grossMicro = grossW / (10n ** 12n);
  const bps = Math.max(LPMATCH.minRecoupBps, Math.min(LPMATCH.maxRecoupBps, Math.round(Number(recoupBps) || LPMATCH.defaultRecoupBps)));
  const rawRecoupM = (grossMicro * BigInt(bps) + 9999n) / 10000n;
  const totalRecoupMicro = rawRecoupM > grossMicro ? grossMicro : rawRecoupM;

  // 将 grossMicro 按精确 wei 拆分到各片，子微单位余数确定性归最大片，保证 Σ(sliceGrossM) === grossMicro
  const sliceGrossM = normSlices.map((sl) => sl.amountWei / (10n ** 12n));
  let sumGm = 0n, maxIdx = 0;
  for (let i = 0; i < normSlices.length; i++) {
    sumGm += sliceGrossM[i];
    if (normSlices[i].amountWei > normSlices[maxIdx].amountWei) maxIdx = i;
  }
  if (grossMicro > sumGm) sliceGrossM[maxIdx] += (grossMicro - sumGm);

  // 将总 recoupMicro 按片比例分配，保证 Σ(sliceRecoupM) === totalRecoupMicro 且不超各片总额
  const sliceRecoupM = sliceGrossM.map((gm) => (grossMicro > 0n ? (totalRecoupMicro * gm) / grossMicro : 0n));
  let sumRm = 0n;
  for (const rm of sliceRecoupM) sumRm += rm;
  let remRm = totalRecoupMicro - sumRm;
  for (let i = 0; i < sliceRecoupM.length && remRm > 0n; i++) {
    const idx = (maxIdx + i) % sliceRecoupM.length;
    const cap = sliceGrossM[idx] - sliceRecoupM[idx];
    const add = remRm <= cap ? remRm : cap;
    sliceRecoupM[idx] += add;
    remRm -= add;
  }

  const mergedAllocMap = new Map();
  const byBatchAgg = {};
  const sliceBreakdown = [];
  let totAilM = 0n, totTokBM = 0n, totPlatM = 0n;
  const poolSet = new Set();

  for (let i = 0; i < normSlices.length; i++) {
    const sl = normSlices[i];
    poolSet.add(sl.poolId);
    const eligibleEntries = validatedPoolEntries[sl.poolId] || [];
    const r = splitBatchSettlement(null, bps, eligibleEntries, {
      grossMicro: sliceGrossM[i],
      fixedRecoupMicro: sliceRecoupM[i],
      expectedPoolId: sl.poolId,
      batchMap,
      windowStartMs: sl.windowStartMs,
      windowEndMs: sl.windowEndMs,
      requireWindow: true
    });
    totAilM += BigInt(r.ailSideMicro);
    totTokBM += BigInt(r.tokBSideMicro);
    totPlatM += BigInt(r.platMicro);

    for (const al of r.allocs) {
      const addM = BigInt(al.amtMicro);
      const prev = mergedAllocMap.get(al.entryId);
      if (prev) {
        if (prev.user !== al.user || prev.batchId !== al.batchId || prev.poolId !== al.poolId || prev.side !== al.side) {
          throw new Error("DUPLICATE_ALLOC_METADATA_MISMATCH: 份额 " + String(al.entryId) + " 跨片归属元信息不一致");
        }
        prev.amtMicro += addM;
      } else {
        mergedAllocMap.set(al.entryId, {
          entryId: al.entryId,
          batchId: al.batchId,
          poolId: al.poolId,
          side: al.side,
          user: al.user,
          amtMicro: addM
        });
      }
    }
    for (const [bid, bst] of Object.entries(r.byBatch || {})) {
      if (!byBatchAgg[bid]) {
        byBatchAgg[bid] = { batchId: bid, poolId: bst.poolId, ailMicro: 0n, tokBMicro: 0n, totalMicro: 0n };
      }
      byBatchAgg[bid].ailMicro += BigInt(bst.ailMicro);
      byBatchAgg[bid].tokBMicro += BigInt(bst.tokBMicro);
      byBatchAgg[bid].totalMicro += BigInt(bst.totalMicro);
    }
    sliceBreakdown.push({
      claimTx: sl.claimTx,
      lockId: sl.lockId,
      poolId: sl.poolId,
      windowStartMs: sl.windowStartMs,
      windowEndMs: sl.windowEndMs,
      amountWei: sl.amountWei.toString(),
      grossMicro: r.grossMicro,
      grossAil: r.grossAil,
      recoupMicro: r.recoupMicro,
      netAil: r.netAil,
      ailSideTotal: r.ailSideTotal,
      tokBSideTotal: r.tokBSideTotal,
      platTotal: r.platTotal,
      byBatch: r.byBatch
    });
  }

  const allocs = Array.from(mergedAllocMap.values())
    .sort((a, b) => String(a.entryId).localeCompare(String(b.entryId)))
    .map((x) => ({
      entryId: x.entryId,
      batchId: x.batchId,
      poolId: x.poolId,
      side: x.side,
      user: x.user,
      amtMicro: x.amtMicro.toString(),
      amt: microToNum(x.amtMicro)
    }));

  let checkCustM = 0n;
  for (const a of allocs) checkCustM += BigInt(a.amtMicro);
  const netMicro = grossMicro - totalRecoupMicro;
  if (checkCustM !== (totAilM + totTokBM) || (totalRecoupMicro + totAilM + totTokBM + totPlatM !== grossMicro)) {
    throw new Error("MULTI_SLICE_CONSERVATION_FAIL: 多切片汇总守恒校验未通过");
  }

  const byBatch = {};
  for (const [bid, st] of Object.entries(byBatchAgg)) {
    byBatch[bid] = {
      batchId: bid,
      poolId: st.poolId,
      ailMicro: st.ailMicro.toString(),
      tokBMicro: st.tokBMicro.toString(),
      totalMicro: st.totalMicro.toString(),
      ailAil: microToNum(st.ailMicro),
      tokBAil: microToNum(st.tokBMicro),
      totalAil: microToNum(st.totalMicro)
    };
  }

  const poolIdSummary = poolSet.size === 1 ? Array.from(poolSet)[0] : "multi";
  return {
    poolId: poolIdSummary,
    grossMicro: grossMicro.toString(),
    recoupMicro: totalRecoupMicro.toString(),
    netMicro: netMicro.toString(),
    ailSideMicro: totAilM.toString(),
    tokBSideMicro: totTokBM.toString(),
    platMicro: totPlatM.toString(),
    grossAil: microToNum(grossMicro),
    recoupBps: bps,
    recoupAil: microToNum(totalRecoupMicro),
    netAil: microToNum(netMicro),
    ailSideTotal: microToNum(totAilM),
    tokBSideTotal: microToNum(totTokBM),
    custTotal: microToNum(totAilM + totTokBM),
    leadTotal: microToNum(totAilM),
    platTotal: microToNum(totPlatM),
    entryCount: allocs.length,
    allocs,
    byBatch,
    sliceBreakdown
  };
}

/**
 * 历史错账冲正计划纯数学引擎（带「已打款/已复投底线补贴保护」与绝对总账守恒）：
 *   - 将旧跨池错误分账重算为新分池按时窗正确分账；
 *   - 凡旧错账中已链上打款或已复投提交的零头（paidAil > otherEarned），按 minKeepM 保底保留，
 *     差额 subsidyMicro 100% 由平台本轮分成 platMicro 垫付冲平（绝不破坏 K_PAY_STATE/K_PAY_LEDGER 不可变性，绝不产生 PAID_EXCEEDS_EARNED 冲突）；
 *   - 严格守恒：recoupMicro + Σ(finalAllocs) + newPlatMicro === grossMicro 且 newPlatMicro >= 0。
 */
export function computeResyncSettlementPlan(oldSettleOp, newSplitRes, entries, unlockTx) {
  const opUtx = String((oldSettleOp && oldSettleOp.unlockTx) || "").toLowerCase();
  const argUtx = String(unlockTx || "").toLowerCase();
  if (argUtx && opUtx && argUtx !== opUtx) {
    throw new Error("RESYNC_UNLOCKTX_MISMATCH: 传入 unlockTx 与旧分账记录 unlockTx 不一致");
  }
  const utx = argUtx || opUtx;
  if (!utx || !oldSettleOp || !Array.isArray(oldSettleOp.allocs) || !newSplitRes || !Array.isArray(newSplitRes.allocs)) {
    throw new Error("RESYNC_INVALID_INPUT: 缺少旧分账记录或新分账结果");
  }
  const grossM = BigInt(String(oldSettleOp.grossMicro || "0"));
  const recoupM = BigInt(String(oldSettleOp.recoupMicro || "0"));
  const oldPlatM = BigInt(String(oldSettleOp.platMicro || "0"));
  if (grossM !== BigInt(String(newSplitRes.grossMicro || "0")) || recoupM !== BigInt(String(newSplitRes.recoupMicro || "0"))) {
    throw new Error("RESYNC_GROSS_MISMATCH: 新旧分账解锁总额或成本回收额不一致，已拦截");
  }

  const entryById = new Map();
  for (const e of (Array.isArray(entries) ? entries : [])) {
    if (e && e.id) {
      const eidStr = String(e.id);
      if (entryById.has(eidStr)) throw new Error("DUPLICATE_ENTRY_ID: 冲正份额表存在重复主键 " + eidStr);
      entryById.set(eidStr, e);
    }
  }

  const oldMap = new Map();
  let sumOldAllocsM = 0n;
  for (const al of oldSettleOp.allocs) {
    if (!al || !al.entryId) continue;
    const eid = String(al.entryId);
    const m = al.amtMicro !== undefined ? BigInt(String(al.amtMicro)) : (toMicro(al.amt) || 0n);
    if (m < 0n) throw new Error("RESYNC_OLD_ALLOC_NEGATIVE: 旧分账记录存在负数分配");
    oldMap.set(eid, (oldMap.get(eid) || 0n) + m);
    sumOldAllocsM += m;
  }
  if (recoupM + sumOldAllocsM + oldPlatM !== grossM || oldPlatM < 0n) {
    throw new Error("RESYNC_OLD_CONSERVATION_FAIL: 旧分账清单自身总额不守恒，已熔断拒绝自动冲正");
  }
  const newMap = new Map();
  let sumNewAllocsM = 0n;
  for (const al of newSplitRes.allocs) {
    if (!al || !al.entryId) continue;
    const eid = String(al.entryId);
    const m = al.amtMicro !== undefined ? BigInt(String(al.amtMicro)) : (toMicro(al.amt) || 0n);
    if (m < 0n) throw new Error("RESYNC_NEW_ALLOC_NEGATIVE: 新分账结果存在负数分配");
    newMap.set(eid, (newMap.get(eid) || 0n) + m);
    sumNewAllocsM += m;
  }
  const newSplitPlatM = BigInt(String(newSplitRes.platMicro || "0"));
  if (recoupM + sumNewAllocsM + newSplitPlatM !== grossM || newSplitPlatM < 0n) {
    throw new Error("RESYNC_NEW_CONSERVATION_FAIL: 新分账输入总额不守恒，已熔断拒绝冲正");
  }

  // 双向交叉校验：
  // 1) 份额表中所有带有 earnedBy[utx] 的记录必须与 oldSettleOp.allocs 完全一致；
  // 2) oldSettleOp.allocs 中每笔正额分配都必须在份额表中实际入账且 earnedBy[utx] === oldM（防止部分写入状态下误扣其他轮次收益！）
  for (const e of (Array.isArray(entries) ? entries : [])) {
    if (!e || !e.id || !e.earnedBy || e.earnedBy[utx] === undefined) continue;
    const recM = toMicro(e.earnedBy[utx]);
    const expOldM = oldMap.get(String(e.id)) || 0n;
    if (recM === null || recM !== expOldM) {
      throw new Error("RESYNC_OLD_ALLOC_DRIFT: 份额 " + e.id + " 的历史分红记录与旧清单不符，请人工核查");
    }
  }
  for (const [eid, expOldM] of oldMap.entries()) {
    if (expOldM <= 0n) continue;
    const e = entryById.get(eid);
    if (!e) throw new Error("RESYNC_ENTRY_MISSING: 找不到旧清单份额 " + eid);
    if (!e.earnedBy || e.earnedBy[utx] === undefined) {
      throw new Error("RESYNC_OLD_ALLOC_DRIFT: 份额 " + eid + " 尚未记录本轮旧分红 earnedBy[" + utx + "]，禁止误扣其他轮次收益");
    }
    const recM = toMicro(e.earnedBy[utx]);
    if (recM === null || recM !== expOldM) {
      throw new Error("RESYNC_OLD_ALLOC_DRIFT: 份额 " + eid + " 的已记旧分红(" + String(recM) + ")与旧清单(" + expOldM.toString() + ")不符");
    }
  }

  const touchedIds = Array.from(new Set([...oldMap.keys(), ...newMap.keys()])).sort();
  const finalAllocs = [];
  const zeroedEntryIds = [];
  const byBatchOld = {};
  const byBatchNew = {};
  const byBatchSubsidy = {};
  const userDeltaMicro = {};
  let finalAilSideM = 0n, finalTokBSideM = 0n, totalSubsidyM = 0n;

  const addBatchNum = (obj, bid, m) => {
    obj[bid] = (obj[bid] || 0n) + m;
  };

  for (const eid of touchedIds) {
    const e = entryById.get(eid);
    if (!e) throw new Error("RESYNC_ENTRY_MISSING: 找不到份额 " + eid);
    const oldM = oldMap.get(eid) || 0n;
    const trueM = newMap.get(eid) || 0n;
    const curEarnedM = toMicro(e.earnedAil || 0);
    const curPaidM = toMicro(e.paidAil || 0);
    if (curEarnedM === null || curPaidM === null) {
      throw new Error("RESYNC_ENTRY_CORRUPT: 份额 " + eid + " 收益精度损坏");
    }
    const otherEarnedM = curEarnedM - oldM;
    if (otherEarnedM < 0n) {
      throw new Error("RESYNC_EARNED_UNDERFLOW: 份额 " + eid + " 累计收益小于本轮旧分红");
    }
    // Astra B3：汇总该份额所有已记录 earnedBy 轮次，确认累计 earnedAil 足以覆盖全部历史轮次且扣除本轮后不侵占其他轮次！
    let sumAllEarnedByM = 0n;
    let sumOtherEarnedByM = 0n;
    if (e.earnedBy && typeof e.earnedBy === "object") {
      for (const [rk, rv] of Object.entries(e.earnedBy)) {
        const rm = toMicro(rv);
        if (rm === null || rm < 0n) {
          throw new Error("RESYNC_ENTRY_CORRUPT: 份额 " + eid + " 的历史轮次 " + rk + " 分红精度损坏");
        }
        sumAllEarnedByM += rm;
        if (String(rk).toLowerCase() !== utx) sumOtherEarnedByM += rm;
      }
    }
    if (curEarnedM < sumAllEarnedByM || otherEarnedM < sumOtherEarnedByM) {
      throw new Error("RESYNC_EARNED_TOTAL_DRIFT: 份额 " + eid + " 累计收益(" + curEarnedM.toString() + ")小于各轮已记分红合计(" + sumAllEarnedByM.toString() + ")，已熔断防止误扣其他轮次收益");
    }
    const minKeepM = curPaidM > otherEarnedM ? (curPaidM - otherEarnedM) : 0n;
    const finalM = trueM >= minKeepM ? trueM : minKeepM;
    const subsidyM = finalM > trueM ? (finalM - trueM) : 0n;

    if (oldM > 0n) addBatchNum(byBatchOld, e.batchId, oldM);
    if (finalM > 0n) addBatchNum(byBatchNew, e.batchId, finalM);
    if (subsidyM > 0n) addBatchNum(byBatchSubsidy, e.batchId, subsidyM);
    totalSubsidyM += subsidyM;

    const uL = String(e.user || "").toLowerCase();
    userDeltaMicro[uL] = (userDeltaMicro[uL] || 0n) + (finalM - oldM);

    if (finalM > 0n) {
      if (e.side === "ail") finalAilSideM += finalM;
      else finalTokBSideM += finalM;
      finalAllocs.push({
        entryId: eid,
        batchId: e.batchId,
        poolId: String(e.poolId || "").toLowerCase(),
        side: e.side,
        user: uL,
        amtMicro: finalM.toString(),
        amt: microToNum(finalM),
        ...(subsidyM > 0n ? { subsidyMicro: subsidyM.toString() } : {})
      });
    } else if (oldM > 0n) {
      zeroedEntryIds.push(eid);
    }
  }

  const totalFinalCustM = finalAilSideM + finalTokBSideM;
  const netM = grossM - recoupM;
  const newPlatM = netM - totalFinalCustM;
  if (newPlatM < 0n) {
    throw new Error(
      "PLATFORM_SHARE_INSUFFICIENT_FOR_SUBSIDY: 已付零头补贴(" + microToNum(totalSubsidyM) +
      " AiLGNS)超出平台本轮分成(" + microToNum(BigInt(newSplitRes.platMicro)) + " AiLGNS)，已熔断拦截！"
    );
  }
  if (recoupM + finalAilSideM + finalTokBSideM + newPlatM !== grossM) {
    throw new Error("RESYNC_CONSERVATION_FAIL: 冲正总账守恒校验未通过");
  }

  const fmtBatchMap = (mObj) => {
    const out = {};
    for (const [k, v] of Object.entries(mObj)) out[k] = { micro: v.toString(), ail: microToNum(v) };
    return out;
  };
  const userDeltaMicroStr = {};
  for (const [u, d] of Object.entries(userDeltaMicro)) userDeltaMicroStr[u] = d.toString();

  return {
    unlockTx: utx,
    grossMicro: grossM.toString(),
    recoupMicro: recoupM.toString(),
    netMicro: netM.toString(),
    ailSideMicro: finalAilSideM.toString(),
    tokBSideMicro: finalTokBSideM.toString(),
    platMicro: newPlatM.toString(),
    oldPlatMicro: oldPlatM.toString(),
    platDeltaMicro: (newPlatM - oldPlatM).toString(),
    subsidyMicro: totalSubsidyM.toString(),
    grossAil: microToNum(grossM),
    recoupAil: microToNum(recoupM),
    netAil: microToNum(netM),
    ailSideTotal: microToNum(finalAilSideM),
    tokBSideTotal: microToNum(finalTokBSideM),
    platTotal: microToNum(newPlatM),
    oldPlatTotal: microToNum(oldPlatM),
    subsidyAil: microToNum(totalSubsidyM),
    entryCount: finalAllocs.length,
    finalAllocs,
    zeroedEntryIds,
    byBatchOld: fmtBatchMap(byBatchOld),
    byBatchNew: fmtBatchMap(byBatchNew),
    byBatchSubsidy: fmtBatchMap(byBatchSubsidy),
    userDeltaMicro: userDeltaMicroStr
  };
}

/**
 * 满 30 天后的部分/全部统一撤出计划：
 *   - 仅撤出 max(左端申请撤出 LP, 右端申请撤出 LP)，不撤的人原地留在官方池继续生息（0 POL 损耗）；
 *   - 若一边申请撤出比例大于另一边（例如右端撤 20%，左端无人撤），则拆出的左端单币按占比作为「已释放本金」返还给留池左端，
 *     同时把留池左端 lpShares 等比例缩至与剩余 activeLp 一致，永远保持 sum(左端 active) == sum(右端 active) == batch.activeLp！
 */
export function planBatchExit(batch, activeEntries, exitEntries) {
  const activeLp = toBi(batch && batch.activeLp);
  if (activeLp <= 0n) return { exitLp: 0n, remainingLp: 0n, fullExit: false, ailExitLp: 0n, bExitLp: 0n, ailTotalLp: 0n, bTotalLp: 0n };

  const exitSet = new Set((exitEntries || []).map((e) => e.id));
  let ailTotalLp = 0n, bTotalLp = 0n, ailExitLp = 0n, bExitLp = 0n;
  for (const e of activeEntries || []) {
    const w = toBi(e.lpShares);
    if (e.side === "ail") { ailTotalLp += w; if (exitSet.has(e.id)) ailExitLp += w; }
    else { bTotalLp += w; if (exitSet.has(e.id)) bExitLp += w; }
  }

  // 计算左右两端各自要撤出的占比（放大到 activeLp 基准）
  const ailNeedLp = ailTotalLp > 0n ? (activeLp * ailExitLp) / ailTotalLp : 0n;
  const bNeedLp = bTotalLp > 0n ? (activeLp * bExitLp) / bTotalLp : 0n;
  let exitLp = ailNeedLp >= bNeedLp ? ailNeedLp : bNeedLp;
  if (exitLp > activeLp) exitLp = activeLp;
  // 若两边全员退出（或者剩余占比 < 0.5%），直接全清防残留灰尘
  const fullExit = (ailExitLp >= ailTotalLp && ailTotalLp > 0n) || (bExitLp >= bTotalLp && bTotalLp > 0n) || (activeLp - exitLp) * 200n < activeLp;
  if (fullExit) exitLp = activeLp;
  return {
    exitLp,
    remainingLp: activeLp - exitLp,
    fullExit,
    ailExitLp,
    bExitLp,
    ailTotalLp,
    bTotalLp
  };
}

// 老期次（第 4 期）发车时除不尽，左右两边的 LP 加起来比整期少十几到一百多个最小单位。这点零头不值钱，只容忍到 1000 个，再多就是账错了
export const LP_DUST = 1000n;
export const lpNear = (x, y) => { const p = toBi(x), q = toBi(y); return (p > q ? p - q : q - p) <= LP_DUST; };

/**
 * 按实际拆池得到的 (ailOutNum, tokBOutNum) 或精确整数 wei（optWei: { ailOutWei, bOutWei }），
 * 用纯 BigInt 精确计算每笔应退回的单币明细与留池份额新权重，确保每个币种 Σ(amtWei) === outWei 零尾差！
 */
export function distributeBatchExit(plan, activeEntries, exitIdsSet, ailOutNum, tokBOutNum, tokBDec, optWei) {
  const bDec = Number.isInteger(tokBDec) ? tokBDec : 18;
  const ailOutWei = (optWei && optWei.ailOutWei !== undefined) ? toBi(optWei.ailOutWei) : decimalToWei(ailOutNum, 18);
  const bOutWei = (optWei && optWei.bOutWei !== undefined) ? toBi(optWei.bOutWei) : decimalToWei(tokBOutNum, bDec);

  function settleSide(side, outWei, dec, totalLp, exitLp) {
    const list = (activeEntries || []).filter((e) => e.side === side && toBi(e.lpShares) > 0n);
    const payouts = [];
    const updates = [];
    if (!list.length || totalLp <= 0n) return { payouts, updates };

    const allocateExact = (rows, denom) => {
      if (!rows.length || outWei <= 0n || denom <= 0n) return rows.map(() => 0n);
      const shares = rows.map((r) => (outWei * r.weight) / denom);
      let sum = 0n;
      for (const s of shares) sum += s;
      const rem = outWei > sum ? (outWei - sum) : 0n;
      if (rem > 0n) {
        // 将整数除法余数（最多 rows.length - 1 wei）确定性归入权重最大的一笔（平权取第一笔），保证严格守恒 Σ === outWei！
        let bestIdx = 0;
        for (let i = 1; i < rows.length; i++) {
          if (rows[i].weight > rows[bestIdx].weight) bestIdx = i;
        }
        shares[bestIdx] += rem;
      }
      return shares;
    };

    if (plan.fullExit) {
      const rows = list.map((e) => ({ e, weight: toBi(e.lpShares) }));
      const weis = allocateExact(rows, totalLp);
      rows.forEach((r, idx) => {
        const w = weis[idx];
        const amtStr = formatWeiExact(w, dec);
        const amtNum = Number(amtStr);
        payouts.push({
          entryId: r.e.id,
          user: String(r.e.user || "").toLowerCase(),
          side,
          kind: "exit_principal",
          amt: amtNum,
          amtStr,
          amtWei: w.toString()
        });
        updates.push({ entryId: r.e.id, status: "exited", newLpShares: "0", returnedAmt: amtStr, returnedWei: w.toString() });
      });
      return { payouts, updates };
    }

    // 统一精确整数比例分配器（把余数确定性归入权重最大的一笔，保证 Σ === totalTarget 严格守恒！）
    const allocateExactTarget = (rows, denom, totalTarget) => {
      if (!rows.length || totalTarget <= 0n || denom <= 0n) return rows.map(() => 0n);
      const shares = rows.map((r) => (totalTarget * r.weight) / denom);
      let sum = 0n;
      for (const s of shares) sum += s;
      const rem = totalTarget > sum ? (totalTarget - sum) : 0n;
      if (rem > 0n) {
        let bestIdx = 0;
        for (let i = 1; i < rows.length; i++) {
          if (rows[i].weight > rows[bestIdx].weight) bestIdx = i;
        }
        shares[bestIdx] += rem;
      }
      return shares;
    };

    // 占整池本次撤出的比例：plan.exitLp / (plan.exitLp + plan.remainingLp)
    const batchLp = plan.exitLp + plan.remainingLp;
    const sideWithdrawnLp = (totalLp * plan.exitLp) / batchLp;
    const extraReleaseLp = sideWithdrawnLp > exitLp ? (sideWithdrawnLp - exitLp) : 0n;
    const stayList = list.filter((e) => !exitIdsSet.has(e.id));
    let stayTotalLp = 0n;
    for (const e of stayList) stayTotalLp += toBi(e.lpShares);

    // Astra R8 B1：只做一次释放 LP 整数分配，再逐笔以 newLp = origLp - relLp 计算留池权重，
    // 严格同时保证：(1) 逐笔 relLp + newLp === origLp 零权益丢失；(2) Σ(relLp) === extraReleaseLp；(3) Σ(newLp) === plan.remainingLp；(4) 绝无 active 份额 LP === 0！
    const stayRows = stayList.map((e) => ({ e, weight: toBi(e.lpShares) }));
    let relWeights = stayRows.map(() => 0n);
    let newLps = stayRows.map((r) => r.weight);
    const exactUnitScale = lpNear(stayTotalLp - extraReleaseLp, plan.remainingLp);
    if (extraReleaseLp > 0n && stayTotalLp > 0n && stayRows.length > 0) {
      relWeights = stayRows.map((r) => (extraReleaseLp * r.weight) / stayTotalLp);
      let sumRel = 0n;
      for (const s of relWeights) sumRel += s;
      let remRel = extraReleaseLp > sumRel ? (extraReleaseLp - sumRel) : 0n;
      const orderByW = stayRows.map((r, i) => ({ i, w: r.weight })).sort((a, b) => (b.w > a.w ? 1 : (b.w < a.w ? -1 : a.i - b.i)));
      if (remRel > 0n) {
        for (const { i, w } of orderByW) {
          if (remRel <= 0n) break;
          const cap = w > 1n ? (w - 1n) : 0n;
          const head = cap > relWeights[i] ? (cap - relWeights[i]) : 0n;
          if (head > 0n) {
            const add = head >= remRel ? remRel : head;
            relWeights[i] += add;
            remRel -= add;
          }
        }
      }
      if (remRel > 0n) {
        for (const { i, w } of orderByW) {
          if (remRel <= 0n) break;
          const head = w > relWeights[i] ? (w - relWeights[i]) : 0n;
          if (head > 0n) {
            const add = head >= remRel ? remRel : head;
            relWeights[i] += add;
            remRel -= add;
          }
        }
      }
      if (exactUnitScale) {
        newLps = stayRows.map((r, i) => r.weight - relWeights[i]);
      } else {
        newLps = allocateExactTarget(stayRows, stayTotalLp, plan.remainingLp);
      }
    } else if (stayRows.length > 0 && !exactUnitScale) {
      newLps = allocateExactTarget(stayRows, stayTotalLp, plan.remainingLp);
    }

    // 1) 统一以精确整数权重汇总主动撤出 + 留池顺带释放（若某笔留池被 100% 释放导致 newLp === 0n，则按全额退出 exit_principal 结清，绝不留 0 LP 僵尸 active！）
    const payRows = [];
    for (const e of list) {
      if (!exitIdsSet.has(e.id)) continue;
      payRows.push({ e, kind: "exit_principal", weight: toBi(e.lpShares) });
    }
    const fullyReleasedStayIds = new Set();
    stayRows.forEach((r, idx) => {
      if (relWeights[idx] > 0n) {
        const fullRel = newLps[idx] <= 0n;
        if (fullRel) fullyReleasedStayIds.add(r.e.id);
        payRows.push({ e: r.e, kind: fullRel ? "exit_principal" : "partial_release", weight: relWeights[idx] });
      }
    });
    let totalPayWeight = 0n;
    for (const r of payRows) totalPayWeight += r.weight;
    const weis = allocateExact(payRows, totalPayWeight);
    const releaseByEntry = new Map();

    payRows.forEach((r, idx) => {
      const w = weis[idx];
      const amtStr = formatWeiExact(w, dec);
      const amtNum = Number(amtStr);
      if (w > 0n) {
        payouts.push({
          entryId: r.e.id,
          user: String(r.e.user || "").toLowerCase(),
          side,
          kind: r.kind,
          amt: amtNum,
          amtStr,
          amtWei: w.toString()
        });
      }
      if (r.kind === "exit_principal") {
        updates.push({ entryId: r.e.id, status: "exited", newLpShares: "0", releasedLp: r.weight.toString(), returnedAmt: amtStr, returnedWei: w.toString() });
      } else {
        releaseByEntry.set(r.e.id, { amtStr, weiStr: w.toString() });
      }
    });

    // 2) 留池份额写入逐笔守恒的 newLpShares（已全额释放结清的除外）
    stayRows.forEach((r, idx) => {
      if (fullyReleasedStayIds.has(r.e.id)) return;
      const rel = releaseByEntry.get(r.e.id) || { amtStr: "0", weiStr: "0" };
      updates.push({
        entryId: r.e.id,
        status: newLps[idx] > 0n ? "active" : "exited",
        newLpShares: newLps[idx].toString(),
        releasedLp: relWeights[idx].toString(),
        returnedAmt: rel.amtStr,
        returnedWei: rel.weiStr
      });
    });
    return { payouts, updates };
  }

  const left = settleSide("ail", ailOutWei, 18, plan.ailTotalLp, plan.ailExitLp);
  const right = settleSide("tokB", bOutWei, bDec, plan.bTotalLp, plan.bExitLp);
  return {
    payouts: left.payouts.concat(right.payouts),
    updates: left.updates.concat(right.updates)
  };
}

// EIP-191 零 Gas 签名文案（前后端必须逐字一致）
export function claimText(addr, amt, ts) {
  return "AiLGNS 撮合 LP · 申请领取收益\n钱包地址：" + String(addr || "").toLowerCase() + "\n申请数量：" + String(amt || "") + " AiLGNS\n时间：" + ts;
}
export function reinvestText(addr, amt, ts) {
  return "AiLGNS 撮合 LP · 收益复投拼车\n钱包地址：" + String(addr || "").toLowerCase() + "\n复投数量：" + String(amt || "") + " AiLGNS\n时间：" + ts;
}
export function autoReinvestText(addr, enabled, ts) {
  const modeLabel = enabled
    ? "开启自动复投（每次分账满 0.005 AiLGNS 自动 0 Gas 复投拼车）"
    : "关闭自动复投（改为手动领取到钱包）";
  return "AiLGNS 撮合 LP · 设置自动复投偏好\n钱包地址：" + String(addr || "").toLowerCase() + "\n模式：" + modeLabel + "\n时间：" + ts;
}
export function exitText(addr, entryId, ts) {
  return "AiLGNS 撮合 LP · 申请到期撤出\n钱包地址：" + String(addr || "").toLowerCase() + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts;
}
export function cancelExitText(addr, entryId, ts) {
  return "AiLGNS 撮合 LP · 取消撤出继续续期\n钱包地址：" + String(addr || "").toLowerCase() + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts;
}
export function refundReqText(addr, entryId, ts) {
  return "AiLGNS 撮合 LP · 发车前申请原路退回\n钱包地址：" + String(addr || "").toLowerCase() + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts;
}
export function cancelRefundText(addr, entryId, ts) {
  return "AiLGNS 撮合 LP · 取消退款继续拼车\n钱包地址：" + String(addr || "").toLowerCase() + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts;
}
export function waiver7702Text(addr, delegate, ts) {
  return "AiLGNS 撮合 LP · EIP-7702 委托自担风险确认\n钱包地址：" + String(addr || "").toLowerCase() + "\n委托合约：" + String(delegate || "").toLowerCase() + "\n声明：本人确认该 EIP-7702 委托为本人知情授权，自愿向该地址收款并自行承担由此产生的一切链上风险\n时间：" + ts;
}
function canonicalizeAdminVal(v) {
  if (v === undefined) return undefined;
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string") {
    const t = v.trim();
    if (/^0x[0-9a-fA-F]{40}$/.test(t) || /^0x[0-9a-fA-F]{64}$/.test(t)) return t.toLowerCase();
    return v;
  }
  if (Array.isArray(v)) {
    return v.map((item) => {
      const c = canonicalizeAdminVal(item);
      return c === undefined ? null : c;
    });
  }
  if (typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      const c = canonicalizeAdminVal(v[k]);
      if (c !== undefined) out[k] = c;
    }
    return out;
  }
  return String(v);
}

export function adminParamsCanonical(action, payload) {
  const act = String(action || "").trim();
  const b = (payload && typeof payload === "object" && !Array.isArray(payload)) ? payload : {};
  // 默认全绑定（Fable R7 B3 / Astra R7 B10）：仅剔除鉴权传输头字段，其余所有业务字段（含 user / allowFeeDeduct / feeNote / opId / 显式空值 / 嵌套字段与未知字段）全部递归键排序纳入签名摘要
  const STRIP = new Set(["key", "sig", "ts", "adminAddr", "ref", "action"]);
  const norm = { action: act };
  for (const k of Object.keys(b).sort()) {
    if (STRIP.has(k)) continue;
    const c = canonicalizeAdminVal(b[k]);
    if (c !== undefined) norm[k] = c;
  }
  const ordered = {};
  for (const k of Object.keys(norm).sort()) ordered[k] = norm[k];
  return JSON.stringify(ordered);
}

export function adminText(addr, action, ref, ts, paramsHash) {
  let txt = "AiLGNS 撮合 LP · 管理确认\n操作钱包：" + String(addr || "").toLowerCase() + "\n动作：" + String(action || "") + "\n单号：" + String(ref || "-") + "\n时间：" + ts;
  if (paramsHash) txt += "\n参数摘要：" + String(paramsHash).toLowerCase();
  return txt;
}

function weiToCleanNum(w, dec) {
  const b = BigInt(w || 0n);
  if (b <= 0n) return 0;
  const d = BigInt(dec);
  const v = dec >= 6 ? Number(b / (10n ** (d - 6n))) / 1e6 : Number(b) / Math.pow(10, dec);
  return dec === 9 ? Math.floor(v * 100 + 1e-9) / 100 : r6(v);
}

/**
 * 「有多少配多少」按先到先得（FIFO）计算本侧上池份额与超出滚入下期明细：
 *  - 当实耗数量 >= 99.5% 排队总量时视作全额配平，全部转 active；
 *  - 若实耗 < 99.5% 排队总量，严格按入场时间早晚吃满 usedWei，跨边界那一笔按比例拆成「本次上池 + 剩余顺延下期」，后续单整体滚入 nextBatchId 队首。
 */
export function allocateLaunchFifo(sideEntries, usedWei, lpWei, nextBatchId, tokenDec) {
  const list = Array.isArray(sideEntries) ? sideEntries : [];
  const lp = BigInt(lpWei || 0n);
  if (!list.length || lp <= 0n) {
    return { partial: false, activeUpdates: [], rolloverNewEntries: [], rolloverMoves: [], matchedWei: 0n, excessWei: 0n };
  }

  const ordered = list.map((e, idx) => ({ e, idx })).sort((a, b) => {
    const dt = (Number(a.e.depositAt) || 0) - (Number(b.e.depositAt) || 0);
    return dt !== 0 ? dt : a.idx - b.idx;
  }).map((x) => x.e);

  let sumW = 0n;
  for (const e of ordered) sumW += toBi(e.amtWei);
  if (sumW <= 0n) {
    return { partial: false, activeUpdates: [], rolloverNewEntries: [], rolloverMoves: [], matchedWei: 0n, excessWei: 0n };
  }

  const rawUsed = toBi(usedWei);
  const effUsed = rawUsed > sumW ? sumW : rawUsed;
  if (effUsed <= 0n) {
    return { partial: false, activeUpdates: [], rolloverNewEntries: [], rolloverMoves: [], matchedWei: 0n, excessWei: sumW };
  }

  // 精确整数分配 LP 份额（余数归入最大权重笔，且正本金份额强制 >= 1 wei LP，保证 Σ(lpShares) === lp 严格守恒且绝无 0 LP 死份额 — Astra R7 B13）
  const allocLpExact = (weights, denom) => {
    if (!weights.length || denom <= 0n) return weights.map(() => 0n);
    const shares = weights.map((w) => (w * lp) / denom);
    let sum = 0n;
    for (const s of shares) sum += s;
    const remLp = lp > sum ? (lp - sum) : 0n;
    if (remLp > 0n) {
      let best = 0;
      for (let i = 1; i < weights.length; i++) if (weights[i] > weights[best]) best = i;
      shares[best] += remLp;
    }
    let posCount = 0n;
    for (let i = 0; i < weights.length; i++) if (weights[i] > 0n) posCount += 1n;
    if (posCount > 0n && lp >= posCount) {
      let borrowed = 0n;
      for (let i = 0; i < weights.length; i++) {
        if (weights[i] > 0n && shares[i] === 0n) {
          shares[i] = 1n;
          borrowed += 1n;
        }
      }
      while (borrowed > 0n) {
        let donor = -1;
        for (let i = 0; i < shares.length; i++) {
          if (shares[i] > 1n && (donor === -1 || shares[i] > shares[donor])) donor = i;
        }
        if (donor === -1) break;
        const avail = shares[donor] - 1n;
        const take = avail >= borrowed ? borrowed : avail;
        shares[donor] -= take;
        borrowed -= take;
      }
    }
    return shares;
  };

  // 严禁 99.5% 静默当全额投入（Astra B9）：仅当 effUsed === sumW 才全额转 active，任何未投入余量精确顺延下期！
  if (effUsed === sumW) {
    const lpList = allocLpExact(ordered.map((e) => toBi(e.amtWei)), sumW);
    const activeUpdates = ordered.map((e, idx) => ({
      entryId: e.id,
      lpShares: lpList[idx].toString(),
      split: false
    }));
    const hasZeroLpShare = activeUpdates.some((u) => toBi(u.lpShares) <= 0n);
    return { partial: false, activeUpdates, rolloverNewEntries: [], rolloverMoves: [], matchedWei: sumW, excessWei: 0n, hasZeroLpShare };
  }

  let rem = effUsed;
  const matched = [];
  const rolloverNewEntries = [];
  const rolloverMoves = [];

  for (const e of ordered) {
    const w = toBi(e.amtWei);
    if (w <= 0n) continue;
    if (rem >= w) {
      matched.push({ e, matchedWei: w, split: false });
      rem -= w;
    } else if (rem > 0n) {
      const leftW = w - rem;
      const origDai = Number(e.sideDaiAtJoin) || 0;
      const actDai = Math.round(origDai * (Number((rem * 10000n) / w) / 10000) * 100) / 100;
      const rollDai = Math.max(0, Math.round((origDai - actDai) * 100) / 100);
      matched.push({
        e,
        matchedWei: rem,
        split: true,
        newAmtWei: rem.toString(),
        newAmtNum: weiToCleanNum(rem, tokenDec),
        newSideDai: actDai
      });
      rolloverNewEntries.push({
        ...e,
        id: e.id + "-R-" + String(nextBatchId || "N").replace(/[^A-Za-z0-9]/g, ""),
        rootEntryId: e.rootEntryId || e.id,
        batchId: nextBatchId,
        amtWei: leftW.toString(),
        amtNum: weiToCleanNum(leftW, tokenDec),
        sideDaiAtJoin: rollDai,
        lpShares: "0",
        status: "queued",
        earnedAil: 0,
        paidAil: 0,
        exitReqAt: 0,
        exitTx: "",
        returnTx: "",
        returnAmt: "",
        exitedAt: 0,
        rolledFrom: e.batchId
      });
      rem = 0n;
    } else {
      rolloverMoves.push({ entryId: e.id, nextBatchId, rolledFrom: e.batchId });
    }
  }

  let totalMatchedW = 0n;
  for (const m of matched) totalMatchedW += m.matchedWei;
  const lpListPart = totalMatchedW > 0n ? allocLpExact(matched.map((m) => m.matchedWei), totalMatchedW) : [];
  const activeUpdates = totalMatchedW > 0n
    ? matched.map((m, idx) => ({
        entryId: m.e.id,
        lpShares: lpListPart[idx].toString(),
        split: m.split,
        newAmtWei: m.newAmtWei,
        newAmtNum: m.newAmtNum,
        newSideDai: m.newSideDai
      }))
    : [];

  return {
    partial: true,
    activeUpdates,
    rolloverNewEntries,
    rolloverMoves,
    matchedWei: totalMatchedW,
    excessWei: sumW - totalMatchedW,
    hasZeroLpShare: activeUpdates.some((u) => toBi(u.lpShares) <= 0n)
  };
}

/**
 * 可信代币元数据查找与打款单金额精确整数解析（唯一共享实现，Fable R7 B1 / Astra R7 B2）：
 *   - 严格匹配 LPMATCH.tokens 白名单（禁止信任打款单自定义 decimals 或未白名单地址）；
 *   - 同时存在 amtWei 与 amtStr/amt 时必须交叉一致，不一致返回 0n 触发 fail-closed 熔断。
 */
export function trustedTokenMetaForPayout(py) {
  const ta = String((py && py.tokenAddr) || "").trim().toLowerCase();
  if (!ta) return null;
  for (const meta of Object.values(LPMATCH.tokens)) {
    if (String(meta.addr).toLowerCase() === ta) {
      return { addr: String(meta.addr).toLowerCase(), sym: meta.sym, dec: meta.dec };
    }
  }
  return null;
}

function parseStrictPosWei(v) {
  if (typeof v === "bigint") return v > 0n ? v : null;
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (!/^[0-9]+$/.test(s)) return null;
  try {
    const b = BigInt(s);
    return b > 0n ? b : null;
  } catch (e) {
    return null;
  }
}

export function payoutReqWei(py, metaOpt) {
  if (!py) return 0n;
  const meta = metaOpt || trustedTokenMetaForPayout(py);
  if (!meta) return 0n;
  // Astra R8 B9：区分字段缺失与显式非法值——若 amtWei 显式存在但非法（非纯数字或 <= 0），严禁回退到 amtStr！
  const hasExplicitAmtWei = py.amtWei !== undefined && py.amtWei !== null && String(py.amtWei).trim() !== "";
  let rawW = 0n;
  if (hasExplicitAmtWei) {
    const parsed = parseStrictPosWei(py.amtWei);
    if (parsed === null) return 0n;
    rawW = parsed;
  }
  const hasExplicitAmtStr = py.amtStr !== undefined && py.amtStr !== null && String(py.amtStr).trim() !== "";
  if (py.kind === "principal" && rawW > 0n) {
    if (hasExplicitAmtStr) {
      const strW = decimalToWei(py.amtStr, meta.dec);
      if (strW <= 0n || strW !== rawW) return 0n;
    }
    return rawW;
  }
  const decSrc = hasExplicitAmtStr ? py.amtStr : py.amt;
  const hasDecSrc = decSrc !== undefined && decSrc !== null && String(decSrc).trim() !== "";
  const decW = hasDecSrc ? decimalToWei(decSrc, meta.dec) : 0n;
  if (hasExplicitAmtStr && decW <= 0n) return 0n;
  if (rawW > 0n && hasDecSrc && (decW <= 0n || rawW !== decW)) return 0n;
  return rawW > 0n ? rawW : decW;
}

/**
 * 严格按币种与整数 wei 计算专户当前可支配（非客户负债）的空闲代币余额（严格熔断版 · Astra R8 B9）：
 *   - 逐笔严格校验排队本金 amtWei、分红余额、待打款单金额及重复 payoutId 一致性；
 *   - 任意字段损坏或同 ID 冲突直接返回 ok:false / freeWei:0n 熔断，严禁静默按 0 负债继续！
 */
export function computeVaultFreeTokenWeiStrict(entries, payouts, tokenAddr, vaultTokBalWei, extraReservedWei, vaultAddr, opts) {
  const balW = toBi(vaultTokBalWei);
  const opt = (opts && typeof opts === "object") ? opts : {};
  const tokL = String(tokenAddr || "").toLowerCase();
  const ailAddrL = String(LPMATCH.tokens.ailgns.addr || "").toLowerCase();
  const isAil = !tokL || tokL === ailAddrL;
  let extraW = 0n;
  if (extraReservedWei !== undefined && extraReservedWei !== null && extraReservedWei !== 0 && extraReservedWei !== 0n && extraReservedWei !== "0") {
    const pe = parseStrictPosWei(extraReservedWei);
    if (pe === null) {
      return { ok: false, freeWei: 0n, code: "CORRUPT_EXTRA_RESERVE", error: "额外预留负债金额格式损坏，已熔断禁止动用专户余额" };
    }
    extraW = pe;
  }
  let principalW = 0n;
  let unpaidRewardMicro = 0n;
  for (const e of (entries || [])) {
    if (!e) continue;
    const txL = String(e.depositTx || "").toLowerCase();
    const eTokL = String(e.tokenAddr || "").toLowerCase();
    const matchTok = isAil ? (e.side === "ail" || eTokL === ailAddrL) : (eTokL === tokL);
    if (matchTok && (e.status === "queued" || e.status === "refund_requested" || e.status === "reinvest_pending")) {
      if (!(opt.excludeVaultBalance && txL === "vault-balance")) {
        const ew = parseStrictPosWei(e.amtWei);
        if (ew === null) {
          return { ok: false, freeWei: 0n, code: "CORRUPT_ENTRY_PRINCIPAL", error: "份额本金字段 amtWei 损坏（" + String(e.id || "?") + "），已熔断禁止动用专户余额" };
        }
        principalW += ew;
      }
    }
    if (isAil) {
      const em = toMicro(e.earnedAil || 0);
      const pm = toMicro(e.paidAil || 0);
      if (em === null || pm === null) {
        return { ok: false, freeWei: 0n, code: "CORRUPT_ENTRY_REWARD", error: "份额分红余额字段损坏（" + String(e.id || "?") + "），已熔断禁止动用专户余额" };
      }
      if (em > pm) unpaidRewardMicro += (em - pm);
    }
  }
  let reqRewardW = 0n;
  let reqPrincipalW = 0n;
  const seenPayouts = new Map();
  for (const p of (payouts || [])) {
    if (!p) continue;
    const pid = p.id ? String(p.id) : "";
    if (pid && seenPayouts.has(pid)) {
      const prev = seenPayouts.get(pid);
      if (
        prev.status !== p.status ||
        String(prev.tokenAddr || "").toLowerCase() !== String(p.tokenAddr || "").toLowerCase() ||
        String(prev.to || "").toLowerCase() !== String(p.to || "").toLowerCase() ||
        String(prev.amtWei || "") !== String(p.amtWei || "") ||
        String(prev.amtStr !== undefined ? prev.amtStr : prev.amt || "") !== String(p.amtStr !== undefined ? p.amtStr : p.amt || "")
      ) {
        return { ok: false, freeWei: 0n, code: "DUPLICATE_PAYOUT_CONFLICT", error: "检测到同单号冲突打款记录（" + pid + "），已熔断禁止动用专户余额" };
      }
      continue;
    }
    if (pid) seenPayouts.set(pid, p);
    if (p.status !== "requested") continue;
    const pTokL = String(p.tokenAddr || "").toLowerCase();
    const symU = String(p.tokenSym || "").trim().toUpperCase();
    const matchP = isAil
      ? (!pTokL || pTokL === ailAddrL || symU === "AILGNS")
      : (pTokL === tokL);
    if (!matchP) continue;
    const meta = trustedTokenMetaForPayout(p) || (isAil && !pTokL && (!symU || symU === "AILGNS")
      ? { addr: ailAddrL, sym: LPMATCH.tokens.ailgns.sym, dec: LPMATCH.tokens.ailgns.dec }
      : null);
    const pw = meta ? payoutReqWei(p, meta) : 0n;
    if (pw <= 0n) {
      return { ok: false, freeWei: 0n, code: "INVALID_PAYOUT_LIABILITY", error: "待付打款单金额或币种元数据损坏（" + String(p.id || "?") + "），已熔断禁止动用专户余额" };
    }
    if (p.kind === "reward") reqRewardW += pw;
    else if (p.kind !== "reinvest") reqPrincipalW += pw;
  }
  const unpaidRewardW = isAil ? (unpaidRewardMicro * (10n ** 12n)) : 0n;
  const rewardLiabW = isAil ? (reqRewardW > unpaidRewardW ? reqRewardW : unpaidRewardW) : 0n;
  const totalReservedW = principalW + rewardLiabW + reqPrincipalW + extraW;
  const freeWei = balW > totalReservedW ? (balW - totalReservedW) : 0n;
  return { ok: true, freeWei, principalW, rewardLiabW, reqPrincipalW, totalReservedW };
}

export function computeVaultFreeTokenWei(entries, payouts, tokenAddr, vaultTokBalWei, extraReservedWei, vaultAddr, opts) {
  const res = computeVaultFreeTokenWeiStrict(entries, payouts, tokenAddr, vaultTokBalWei, extraReservedWei, vaultAddr, opts);
  return res.ok ? res.freeWei : 0n;
}

export function computeVaultFreeAilWei(entries, payouts, vaultAilBalWei, extraReservedWei, vaultAddr, opts) {
  return computeVaultFreeTokenWei(entries, payouts, LPMATCH.tokens.ailgns.addr, vaultAilBalWei, extraReservedWei, vaultAddr, opts);
}

/**
 * 构建「争议暂缓份额（含同源拆分兄弟份额）」统一判定器（单源真相 · 工单 #795 + Astra R8 B13）：
 *   - 任意非 voided 份额带有 disputeHold 时，其自身以及共享 rootEntryId / 去 -M 后缀根 ID / 链上 64 位 depositTx / reinvestId 的同源片段
 *     均被视为争议挂起，统一排除在跨池配平、前端可发车展示及发车冻结计划之外；
 *   - 但仍保留在原始 entries 表中继续计提专户本金负债，直至人工显式解除暂缓或归档作废（status="voided"）。
 */
export function buildDisputedEntryMatcher(entries) {
  const stripM = (id) => String(id || "").replace(/-M\d+$/, "");
  const rootKeys = new Set();
  const txKeys = new Set();
  const reinvKeys = new Set();
  for (const e of (Array.isArray(entries) ? entries : [])) {
    if (!e || !e.disputeHold || e.status === "voided") continue;
    const rk = e.rootEntryId ? String(e.rootEntryId) : stripM(e.id);
    if (rk) rootKeys.add(rk);
    const txL = typeof e.depositTx === "string" ? e.depositTx.trim().toLowerCase() : "";
    if (/^0x[0-9a-f]{64}$/.test(txL)) txKeys.add(txL);
    if (e.reinvestId) reinvKeys.add(String(e.reinvestId));
  }
  return (e) => {
    if (!e || e.status === "voided") return false;
    if (e.disputeHold) return true;
    if (rootKeys.size || txKeys.size || reinvKeys.size) {
      const rk = e.rootEntryId ? String(e.rootEntryId) : stripM(e.id);
      if (rk && rootKeys.has(rk)) return true;
      const txL = typeof e.depositTx === "string" ? e.depositTx.trim().toLowerCase() : "";
      if (/^0x[0-9a-f]{64}$/.test(txL) && txKeys.has(txL)) return true;
      if (e.reinvestId && reinvKeys.has(String(e.reinvestId))) return true;
    }
    return false;
  };
}

/**
 * 跨池智能自动撮合 AiLGNS（所有开放池共享全池排队 AiLGNS，按后台优先顺序自动优先配满首选池、余量自动补次选池）：
 *   - 客户转入 AiLGNS 无需手选池子；LGNS 池优先或高息 gLGNS 池优先均由后台一键切换；
 *   - 专户自有余额自动配平严格调用 computeVaultFreeAilWei，绝不挪用客户未付分红/本金负债；
 *   - 专户份额按所有者分组（绝不跨所有者合并），并避开所有禁止复用的历史退款主键。
 */
export function rebalanceQueuedAil(batches, entries, chain, cfg, opts) {
  const listB = Array.isArray(batches) ? batches : [];
  const listE = Array.isArray(entries) ? entries : [];
  const opt = (opts && typeof opts === "object") ? opts : {};
  const priority = (cfg && cfg.matchPriority === "apr_first") ? "apr_first" : "lgns_first";
  const nowMsReb = Number(opt.nowMs) || Date.now();
  const isLockedOpen = (b) => Boolean(b && b.status === "open" && b.launchPlanId && (b.launchPlanStatus === "executing" || Number(b.planExpiresAt || 0) > nowMsReb));
  const hasExecutingLaunch = listB.some((b) => Boolean(b && b.status === "open" && b.launchPlanStatus === "executing"));
  const lockedOpenIds = new Set(listB.filter((b) => isLockedOpen(b) && opt.ignoreLaunchLock !== true).map((b) => b.id));
  const openBatches = listB.filter((b) => b && b.status === "open" && !lockedOpenIds.has(b.id));
  if (!openBatches.length) {
    return { entries: listE.slice(), summary: null, changed: false };
  }

  const rankOf = (b) => (priority === "apr_first"
    ? (b.poolId === "glgns" ? 0 : 1)
    : (b.poolId === "lgns" ? 0 : 1));
  const orderedOpen = openBatches.slice().sort((a, b) => {
    const rd = rankOf(a) - rankOf(b);
    if (rd !== 0) return rd;
    return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
  });
  const openIds = new Set(orderedOpen.map((b) => b.id));

  // Astra R9 B2 + R10 B2：重组队列前先严格核验全部排队/待退份额的原始 amtWei（共用 validateStrictPositiveWei）；发现任一损坏记录立即完整保留原始列表返回 balanceCheckFailed，绝不静默丢弃客户凭证！
  for (const e of listE) {
    if (!e || (e.status !== "queued" && e.status !== "refund_requested")) continue;
    const wChk = validateStrictPositiveWei(e.amtWei);
    if (!wChk.ok) {
      return {
        entries: listE.slice(),
        summary: {
          priority,
          totalAilNum: 0,
          autoAddedVaultAil: 0,
          balanceCheckFailed: true,
          balanceCheckCode: "CORRUPT_ENTRY_PRINCIPAL",
          balanceCheckError: "份额 " + String(e.id || "?") + " 的本金字段 amtWei 损坏，已完整保留原表并停止再平衡！",
          trimmedVaultAdjustments: [],
          allocations: []
        },
        changed: false
      };
    }
  }

  const stripSplitSuffix = (id) => String(id || "").replace(/-M\d+$/, "");
  const isDisputedEntry = buildDisputedEntryMatcher(listE);

  const keepEntries = [];
  const rawQueuedAil = [];
  for (const e of listE) {
    if (e && e.status === "queued" && e.side === "ail" && openIds.has(e.batchId) && !isDisputedEntry(e)) {
      rawQueuedAil.push(e);
    } else if (e) {
      keepEntries.push(e);
    }
  }

  const forbiddenIds = new Set(keepEntries.map((x) => x && x.id).filter(Boolean));
  if (opt.forbiddenIds) {
    for (const fid of opt.forbiddenIds) if (fid) forbiddenIds.add(String(fid));
  }
  const custMap = new Map();
  // Astra R8 B14 + R9 B3 + Fable R9 W4：专户份额按所有者分组隔离，且带 opId 的人工专户计入单永不与其它 opId 合并（彻底保留 opId 幂等身份！）
  const vaultMap = new Map();
  const ailPx = (chain && chain.ailPx) || 900;
  const defaultVaultOwner = String((cfg && (cfg.leader || cfg.vault)) || LPMATCH.defaultVault).toLowerCase();

  for (const e of rawQueuedAil) {
    const w = BigInt(String(e.amtWei).trim());
    const tx = String(e.depositTx || "").toLowerCase();
    const isVault = tx === "vault-balance";
    const userL = String(e.user || defaultVaultOwner).toLowerCase();
    if (isVault) {
      const vOpId = e.opId ? String(e.opId).trim() : "";
      const vKey = vOpId ? ("op:" + vOpId) : ("auto:" + userL);
      const curV = vaultMap.get(vKey);
      if (!curV) {
        const vBase = vOpId ? String(e.id || "") : (e.rootEntryId || stripSplitSuffix(e.id) || ("EN-VLT-" + userL.slice(2, 8)));
        vaultMap.set(vKey, {
          ...e,
          id: forbiddenIds.has(vBase) ? e.id : vBase,
          rootEntryId: e.rootEntryId || vBase,
          user: userL,
          amtWei: w.toString(),
          sideDaiAtJoin: Number(e.sideDaiAtJoin) || 0,
          depositAt: Number(e.depositAt) || 0,
          _isVault: 1,
          _vKey: vKey
        });
      } else {
        const nw = toBi(curV.amtWei) + w;
        curV.amtWei = nw.toString();
        curV.sideDaiAtJoin = Math.round(((Number(curV.sideDaiAtJoin) || 0) + (Number(e.sideDaiAtJoin) || 0)) * 100) / 100;
        const da = Number(e.depositAt) || 0;
        if (da > 0 && (curV.depositAt <= 0 || da < curV.depositAt)) curV.depositAt = da;
      }
    } else {
      const baseId = e.rootEntryId
        ? String(e.rootEntryId)
        : (e.reinvestId ? String(e.id) : stripSplitSuffix(e.id));
      const safeId = forbiddenIds.has(baseId) ? e.id : baseId;
      const isHexDepTx = /^0x[0-9a-f]{64}$/.test(tx);
      const key = e.reinvestId
        ? ("reinv:" + String(e.reinvestId) + ":" + userL)
        : (isHexDepTx ? ("tx:" + tx + ":" + userL) : ("id:" + safeId + ":" + userL));
      const cur = custMap.get(key);
      if (!cur) {
        custMap.set(key, {
          ...e,
          id: safeId,
          rootEntryId: e.rootEntryId || safeId,
          amtWei: w.toString(),
          sideDaiAtJoin: Number(e.sideDaiAtJoin) || 0,
          depositAt: Number(e.depositAt) || 0,
          _isVault: 0
        });
      } else {
        const nw = toBi(cur.amtWei) + w;
        cur.amtWei = nw.toString();
        cur.sideDaiAtJoin = Math.round(((Number(cur.sideDaiAtJoin) || 0) + (Number(e.sideDaiAtJoin) || 0)) * 100) / 100;
        const da = Number(e.depositAt) || 0;
        if (da > 0 && (cur.depositAt <= 0 || da < cur.depositAt)) cur.depositAt = da;
        if (!cur.rolledFrom && e.rolledFrom) cur.rolledFrom = e.rolledFrom;
        // Astra R8 B13：同源合并必须继承任意兄弟片段上的 disputeHold，严禁合并丢失争议挂起！
        if (!cur.disputeHold && e.disputeHold) cur.disputeHold = e.disputeHold;
      }
    }
  }

  const custCanon = Array.from(custMap.values());
  let totalCustWei = 0n;
  for (const c of custCanon) totalCustWei += toBi(c.amtWei);

  const demands = orderedOpen.map((bt) => {
    let bQWei = 0n;
    for (const e of keepEntries) {
      if (e.batchId === bt.id && e.status === "queued" && e.side === "tokB" && !isDisputedEntry(e)) bQWei += toBi(e.amtWei);
    }
    const pool = LPMATCH.pools[bt.poolId];
    const tokBDec = pool ? pool.tokBDec : 18;
    const resPair = chain && chain.reserves && chain.reserves[bt.poolId];
    const r0 = resPair ? toBi(resPair.r0) : 0n;
    const r1 = resPair ? toBi(resPair.r1) : 0n;
    let needAilWei = 0n;
    if (bQWei > 0n) {
      if (r0 > 0n && r1 > 0n) {
        needAilWei = (bQWei * r0) / r1;
      } else {
        const bPx = (chain && (bt.poolId === "lgns" ? chain.lgnsPx : chain.glgnsPx)) || 0;
        if (bPx > 0 && ailPx > 0) {
          needAilWei = BigInt(Math.round((weiToCleanNum(bQWei, tokBDec) * bPx / ailPx) * 1e6)) * (10n ** 12n);
        }
      }
    }
    return { bt, needAilWei };
  });

  let autoAddedVaultWei = 0n;
  let balanceCheckFailed = false;
  let balanceCheckError = "";
  const trimmedVaultAdjustments = [];
  if (chain && chain.vault) {
    const rawAilWei = chain.vault.ailBalWei;
    const badRawAil = rawAilWei !== undefined && rawAilWei !== null && !/^[0-9]+$/.test(String(rawAilWei));
    // Fable R10 B1 + Astra R10 B4 二次防御：任意开放期次处于发车 executing 期间（加池可能已扣链上余额但份额尚未转 active），严禁裁减其它池的专户份额或自动新增专户份额！
    const rpcFailed = Boolean(chain.vault.rpcFailed || opt.balanceUnavailable || hasExecutingLaunch);
    const vaultBalWei = (!badRawAil && rawAilWei !== undefined && rawAilWei !== null)
      ? BigInt(String(rawAilWei))
      : (BigInt(Math.floor(Math.max(0, Number(chain.vault.ailBal) || 0) * 1e6 + 1e-9)) * (10n ** 12n));
    let lockedVaultWei = 0n;
    for (const ke of keepEntries) {
      if (ke && ke.status === "queued" && ke.side === "ail" && lockedOpenIds.has(ke.batchId) && String(ke.depositTx || "").toLowerCase() === "vault-balance") {
        lockedVaultWei += toBi(ke.amtWei);
      }
    }
    const freeRes = (rpcFailed || badRawAil)
      ? { ok: false, freeWei: 0n, error: "链上专户余额读取失败或格式异常" }
      : computeVaultFreeTokenWeiStrict(
          listE,
          opt.payouts || [],
          LPMATCH.tokens.ailgns.addr,
          vaultBalWei,
          toBi(opt.extraReservedWei || 0n) + lockedVaultWei,
          (cfg && cfg.vault) || "",
          { excludeVaultBalance: true }
        );
    // Astra R8 B10：余额读链失败或负债熔断时严禁删减既有 vault-balance 份额，也不自动新增！
    if (!freeRes.ok) {
      balanceCheckFailed = true;
      balanceCheckError = freeRes.error || "专户负债核验失败";
    } else {
      const maxVaultWei = freeRes.freeWei;
      let existingVaultWei = 0n;
      for (const ve of vaultMap.values()) existingVaultWei += toBi(ve.amtWei);
      let totalDemandWei = 0n;
      for (const d of demands) totalDemandWei += d.needAilWei;

      if (existingVaultWei > maxVaultWei) {
        // 真实可支配余额不足时：优先缩减系统自动配平份额（auto:*），最后才触及带 opId 的人工专户计入单，并生成完整可审计明细！
        let excessToTrim = existingVaultWei - maxVaultWei;
        const vKeys = Array.from(vaultMap.keys()).sort((a, b) => {
          const va = vaultMap.get(a), vb = vaultMap.get(b);
          const aAuto = (!va.opId && va.user === defaultVaultOwner) ? 0 : (!va.opId ? 1 : 2);
          const bAuto = (!vb.opId && vb.user === defaultVaultOwner) ? 0 : (!vb.opId ? 1 : 2);
          return aAuto - bAuto;
        });
        for (const vk of vKeys) {
          if (excessToTrim <= 0n) break;
          const ve = vaultMap.get(vk);
          const vw = toBi(ve.amtWei);
          if (vw <= excessToTrim) {
            excessToTrim -= vw;
            trimmedVaultAdjustments.push({ entryId: ve.id, owner: ve.user, opId: ve.opId || "", beforeWei: vw.toString(), afterWei: "0", removed: true });
            vaultMap.delete(vk);
          } else {
            const nw = vw - excessToTrim;
            excessToTrim = 0n;
            if (nw < 10n ** 14n) {
              trimmedVaultAdjustments.push({ entryId: ve.id, owner: ve.user, opId: ve.opId || "", beforeWei: vw.toString(), afterWei: "0", removed: true });
              vaultMap.delete(vk);
            } else {
              const num = weiToCleanNum(nw, 18);
              trimmedVaultAdjustments.push({ entryId: ve.id, owner: ve.user, opId: ve.opId || "", beforeWei: vw.toString(), afterWei: nw.toString(), removed: false });
              ve.amtWei = nw.toString();
              ve.amtNum = num;
              ve.sideDaiAtJoin = Math.round(num * ailPx * 100) / 100;
            }
          }
        }
      } else if ((!cfg || cfg.autoMatchVault !== false) && totalDemandWei > (totalCustWei + existingVaultWei) && maxVaultWei > existingVaultWei) {
        const deficitWei = totalDemandWei - (totalCustWei + existingVaultWei);
        const freeExtraWei = maxVaultWei - existingVaultWei;
        const addWei = deficitWei < freeExtraWei ? deficitWei : freeExtraWei;
        if (addWei >= 10n ** 14n) {
          const autoKey = "auto:" + defaultVaultOwner;
          const leaderV = vaultMap.get(autoKey);
          if (leaderV) {
            const nextVW = toBi(leaderV.amtWei) + addWei;
            const nextVNum = weiToCleanNum(nextVW, 18);
            leaderV.amtWei = nextVW.toString();
            leaderV.amtNum = nextVNum;
            leaderV.sideDaiAtJoin = Math.round(nextVNum * ailPx * 100) / 100;
          } else {
            const usedKeepIds = new Set(forbiddenIds);
            for (const c of custCanon) if (c && c.id) usedKeepIds.add(c.id);
            for (const ve of vaultMap.values()) if (ve && ve.id) usedKeepIds.add(ve.id);
            const tag = String(orderedOpen[0].id || "OPEN").replace(/[^A-Za-z0-9]/g, "");
            let vltId = "EN-VLT-" + tag;
            let vltSeq = 2;
            while (usedKeepIds.has(vltId)) vltId = "EN-VLT-" + tag + "-" + (vltSeq++);
            const nextVNum = weiToCleanNum(addWei, 18);
            vaultMap.set(autoKey, {
              id: vltId,
              rootEntryId: vltId,
              batchId: orderedOpen[0].id,
              poolId: orderedOpen[0].poolId,
              side: "ail",
              tokenSym: "AiLGNS",
              tokenAddr: LPMATCH.tokens.ailgns.addr,
              tokenDec: 18,
              user: defaultVaultOwner,
              amtWei: addWei.toString(),
              amtNum: nextVNum,
              sideDaiAtJoin: Math.round(nextVNum * ailPx * 100) / 100,
              lpShares: "0",
              depositTx: "vault-balance",
              depositAt: Number(orderedOpen[0].createdAt) || Date.now(),
              status: "queued",
              earnedAil: 0,
              paidAil: 0,
              exitReqAt: 0,
              exitTx: "",
              returnTx: "",
              returnAmt: "",
              exitedAt: 0,
              _isVault: 1
            });
          }
          autoAddedVaultWei = addWei;
        }
      }
    }
  }

  const canonicalQueue = custCanon.concat(Array.from(vaultMap.values()));
  canonicalQueue.sort((a, b) => {
    if (a._isVault !== b._isVault) return a._isVault - b._isVault;
    const dt = (Number(a.depositAt) || 0) - (Number(b.depositAt) || 0);
    if (dt !== 0) return dt;
    return String(a.id || "").localeCompare(String(b.id || ""));
  });

  const remByIdx = canonicalQueue.map((e) => toBi(e.amtWei));
  const merged = canonicalQueue.map(() => new Map());
  const addPiece = (baseIdx, bt, w) => {
    if (w <= 0n) return;
    const m = merged[baseIdx];
    const prev = m.get(bt.id);
    if (prev) prev.amtWei += w;
    else m.set(bt.id, { bt, amtWei: w });
  };

  let curIdx = 0;
  for (const d of demands) {
    let want = d.needAilWei;
    while (want > 0n && curIdx < canonicalQueue.length) {
      const avail = remByIdx[curIdx];
      if (avail <= 0n) { curIdx++; continue; }
      const take = avail < want ? avail : want;
      addPiece(curIdx, d.bt, take);
      remByIdx[curIdx] -= take;
      want -= take;
      if (remByIdx[curIdx] <= 0n) curIdx++;
    }
  }
  for (let i = 0; i < canonicalQueue.length; i++) {
    if (remByIdx[i] > 0n) {
      addPiece(i, orderedOpen[0], remByIdx[i]);
      remByIdx[i] = 0n;
    }
  }

  const batchRank = new Map(orderedOpen.map((b, idx) => [b.id, idx]));
  const allocatedAilEntries = [];
  const poolAllocWei = new Map(orderedOpen.map((b) => [b.id, 0n]));
  let totalAilWei = 0n;
  // 维护全表已占用 + 禁止复用 ID 集合（含历史退款/状态主键），绝不复用旧主键！
  const takenIds = new Set(forbiddenIds);
  const allocUniqueId = (cand, baseId) => {
    if (!takenIds.has(cand)) { takenIds.add(cand); return cand; }
    let n = 2;
    while (takenIds.has(baseId + "-M" + n)) n++;
    const out = baseId + "-M" + n;
    takenIds.add(out);
    return out;
  };

  for (let i = 0; i < canonicalQueue.length; i++) {
    const rawBase = canonicalQueue[i];
    const { _isVault, _vKey, ...base } = rawBase;
    const totalBaseW = toBi(base.amtWei);
    const pieces = Array.from(merged[i].values()).sort((a, b) => (batchRank.get(a.bt.id) || 0) - (batchRank.get(b.bt.id) || 0));
    const origDai = Number(base.sideDaiAtJoin) || (weiToCleanNum(totalBaseW, 18) * ailPx);
    let usedDai = 0;
    for (let k = 0; k < pieces.length; k++) {
      const pc = pieces[k];
      const w = pc.amtWei;
      const isLast = k === pieces.length - 1;
      const dai = isLast
        ? Math.max(0, Math.round((origDai - usedDai) * 100) / 100)
        : (totalBaseW > 0n ? Math.round(origDai * (Number((w * 10000n) / totalBaseW) / 10000) * 100) / 100 : 0);
      usedDai = Math.round((usedDai + dai) * 100) / 100;
      const rawCand = k === 0 ? base.id : (base.id + "-M" + (k + 1));
      const id = allocUniqueId(rawCand, base.id);
      const num = weiToCleanNum(w, 18);
      allocatedAilEntries.push({
        ...base,
        id,
        rootEntryId: base.rootEntryId || base.id,
        batchId: pc.bt.id,
        poolId: pc.bt.poolId,
        amtWei: w.toString(),
        amtNum: num,
        sideDaiAtJoin: dai,
        autoRouted: pc.bt.id !== base.batchId || !!base.autoRouted
      });
      poolAllocWei.set(pc.bt.id, (poolAllocWei.get(pc.bt.id) || 0n) + w);
      totalAilWei += w;
    }
  }

  const sigOf = (arr) => arr.map((e) => `${e.id}|${e.batchId}|${toBi(e.amtWei).toString()}`).sort().join(";");
  const changed = sigOf(rawQueuedAil) !== sigOf(allocatedAilEntries);

  const allocations = orderedOpen.map((b, idx) => {
    const needW = demands[idx].needAilWei;
    const allocW = poolAllocWei.get(b.id) || 0n;
    const matchedW = allocW < needW ? allocW : needW;
    return {
      batchId: b.id,
      poolId: b.poolId,
      demandAil: weiToCleanNum(needW, 18),
      allocatedAil: weiToCleanNum(allocW, 18),
      matchedAil: weiToCleanNum(matchedW, 18)
    };
  });

  return {
    entries: allocatedAilEntries.concat(keepEntries),
    summary: {
      priority,
      totalAilNum: weiToCleanNum(totalAilWei, 18),
      autoAddedVaultAil: weiToCleanNum(autoAddedVaultWei, 18),
      balanceCheckFailed,
      ...(balanceCheckError ? { balanceCheckError } : {}),
      ...(trimmedVaultAdjustments.length ? { trimmedVaultAdjustments } : {}),
      allocations
    },
    changed
  };
}

/**
 * 纯只读计算当前客户每笔排队中（status==="queued"）份额的实时排队进度（前面人数/笔数/数量 + 预计本轮发车状态）。
 * 严格遵循 allocateLaunchFifo 顺序（depositAt ASC, 原索引 ASC），零写入、零改动资金结构、不泄露任何他人地址。
 */
export function buildQueueInfo(viewEntries, openBatches, userAddr) {
  const lc = (v) => String(v || "").toLowerCase();
  const me = lc(userAddr);
  const out = {};
  if (!me) return out;
  const num = (e) => Number(e.amtNum) || 0;
  const sum = (a) => a.reduce((s, o) => s + o.n, 0);
  const rootOf = (e) => String(e.rootEntryId || e.id || "").replace(/-M\d+$/, "");
  const isVault = (e) => lc(e.depositTx) === "vault-balance";
  const btMap = new Map((openBatches || []).filter((b) => b && b.status === "open").map((b) => [b.id, b]));
  const isDisp = buildDisputedEntryMatcher(viewEntries);
  const live = (viewEntries || []).filter((e) => e && e.status === "queued" && btMap.has(e.batchId) && !isDisp(e))
    .map((e, i) => ({ e, i }))
    .sort((x, y) => ((Number(x.e.depositAt) || 0) - (Number(y.e.depositAt) || 0)) || (x.i - y.i))
    .map((x) => x.e);
  for (const e of live) {
    if (lc(e.user) !== me || isVault(e)) continue;
    const ail = e.side === "ail";
    const bt = btMap.get(e.batchId);
    const orders = new Map();
    let lead = 0, seen = false;
    for (const x of live) {
      if (x === e) seen = true;
      if (x.side !== e.side) continue;
      if (!seen && x.batchId === e.batchId) lead += num(x);          // 能不能发车：和真正发车同一个顺序
      if (isVault(x) || (!ail && x.batchId !== e.batchId)) continue; // 名次：AiLGNS 全站一条队，LGNS / gLGNS 各排各的
      const k = rootOf(x);
      const o = orders.get(k) || { k, u: lc(x.user), n: 0 };
      o.n += num(x);
      orders.set(k, o);
    }
    const list = [...orders.values()];
    const at = list.findIndex((o) => o.k === rootOf(e));
    if (at < 0) continue;
    const before = list.slice(0, at);
    const others = before.filter((o) => o.u !== me);
    const total = sum(list);
    const mine = num(e);
    const eq = Number(bt.tokBQueuedAilEq) || 0;
    const cap = ail ? eq : Number(bt.matchableTokBNum) || 0;
    const rate = ail ? 1 : (Number(bt.tokBQueuedNum) > 0 ? eq / Number(bt.tokBQueuedNum) : 0);
    const tol = Math.min(Math.max(cap * 1e-4, !ail && bt.tokBDec === 9 ? 0.02 : 1e-5), mine * 0.01);
    const go = Math.max(0, Math.min(mine, cap - lead));
    const laneCap = ail ? [...btMap.values()].reduce((s, b) => s + (Number(b.tokBQueuedAilEq) || 0), 0) : cap;
    out[e.id] = {
      st: go >= mine - tol ? "full" : go > tol ? "part" : "wait",
      pos: at + 1,
      users: new Set(list.map((o) => o.u)).size,
      aheadUsers: new Set(others.map((o) => o.u)).size,
      aheadOrders: others.length,
      aheadNum: r6(sum(others)),
      selfAhead: before.length - others.length,
      pctAhead: total > 0 ? sum(before) / total : 0,
      pctMine: total > 0 ? list[at].n / total : 0,
      pctLine: total > 0 ? Math.min(1, laneCap / total) : 0,
      gapAil: r6(Math.max(0, lead + mine - cap) * rate)
    };
  }
  return out;
}

/**
 * 永久防重账本对账：防止 Cloudflare KV 并发写入 K_ENTRIES 时把已退回份额覆盖回 queued / refund_requested。
 * 只要 rfLedger.byEntry 中已有完成记录，强制将份额锁定为 refunded 并回填 returnTx / returnAmt。
 */
export function reconcileEntriesWithRefundLedger(entries, rfLedger) {
  const list = Array.isArray(entries) ? entries : [];
  const byEntry = (rfLedger && rfLedger.byEntry && typeof rfLedger.byEntry === "object") ? rfLedger.byEntry : null;
  if (!byEntry || !Object.keys(byEntry).length) return { entries: list, fixed: 0 };
  let fixed = 0;
  const out = list.map((e) => {
    if (!e || !e.id) return e;
    const rec = byEntry[e.id];
    if (!rec) return e;
    if (e.status !== "refunded" || !e.returnTx) {
      fixed++;
      const amt = rec.returnAmt !== undefined && rec.returnAmt !== "" ? rec.returnAmt : (rec.refundedAmt !== undefined && rec.refundedAmt !== "" ? rec.refundedAmt : (e.returnAmt || ""));
      const next = {
        ...e,
        status: "refunded",
        returnTx: rec.refundTx || e.returnTx || "",
        returnAmt: amt,
        refundedAt: rec.at || rec.refundedAt || e.refundedAt || 0,
        refundReqAt: e.refundReqAt || 0,
        ...(rec.refundedTo && rec.isRedirected ? { refundedTo: rec.refundedTo, redirectTicket: rec.redirectTicket || e.redirectTicket || "" } : {}),
        ...(Object.hasOwn(rec, "feeDeductedWei") ? { feeDeductedWei: toBi(rec.feeDeductedWei).toString() } : {}),
        ...(Object.hasOwn(rec, "feeDeductedAmt") ? { feeDeductedAmt: String(rec.feeDeductedAmt != null ? rec.feeDeductedAmt : "") } : {}),
        ...(Object.hasOwn(rec, "feeNote") ? { feeNote: String(rec.feeNote != null ? rec.feeNote : "") } : {})
      };
      delete next.disputeHold;
      return next;
    }
    return e;
  });
  return { entries: out, fixed };
}

/**
 * 严格计算单笔链上入场交易当前绝对可退上限（防多退、防重复退款、防拆单后重复退）：
 *   maxRefundableWei = max(0, onChainDepositWei - activeOrExitedSameTxWei - kvRefundedSameTxWei - unrecordedOutWei)
 */
export function computeRefundCap(opts) {
  const o = opts || {};
  const onChainDepositWei = toBi(o.onChainDepositWei);
  const activeOrExitedSameTxWei = toBi(o.activeOrExitedSameTxWei);
  const kvRefundedSameTxWei = toBi(o.kvRefundedSameTxWei);
  const unrecordedOutWei = toBi(o.unrecordedOutWei);
  const usedWei = activeOrExitedSameTxWei + kvRefundedSameTxWei + unrecordedOutWei;
  const maxRefundableWei = onChainDepositWei > usedWei ? (onChainDepositWei - usedWei) : 0n;
  const strictKvCapWei = onChainDepositWei > (activeOrExitedSameTxWei + kvRefundedSameTxWei)
    ? (onChainDepositWei - activeOrExitedSameTxWei - kvRefundedSameTxWei)
    : 0n;
  return {
    onChainDepositWei,
    activeOrExitedSameTxWei,
    kvRefundedSameTxWei,
    unrecordedOutWei,
    strictKvCapWei,
    maxRefundableWei
  };
}

/**
 * 严格核销链上退币交易回执（防贴错历史旧单、防灰尘假核销、防超额绑定）。
 */
export function validateRefundSettlement(opts) {
  const o = opts || {};
  const reqWei = toBi(o.reqWei);
  const maxRefundableWei = toBi(o.maxRefundableWei);
  const backWei = toBi(o.backWei);
  const depositAtMs = Number(o.depositAtMs) || 0;
  const refundBlockAtMs = Number(o.refundBlockAtMs) || 0;

  if (reqWei <= 0n) {
    return { ok: false, code: "ZERO_REQ", error: "本笔份额应退金额无效（≤ 0），严禁执行核销！" };
  }
  if (backWei <= 0n) {
    return { ok: false, code: "ZERO_BACK", error: "回执未查到专户退回该币种给用户的链上记录" };
  }
  if (depositAtMs > 0 && refundBlockAtMs > 0 && refundBlockAtMs < depositAtMs - 120000) {
    return { ok: false, code: "OLD_TX", error: "该笔退币交易时间早于客户入场转账时间，严禁拿历史旧交易冒充核销！" };
  }
  if (maxRefundableWei <= 0n) {
    return { ok: false, code: "ZERO_CAP", error: "该笔入场资金链上剩余可退额度为 0（已退清或已上池），严禁重复退款！" };
  }
  const settledWei = o.settledWei !== undefined ? toBi(o.settledWei) : backWei;
  if (settledWei < backWei) {
    return { ok: false, code: "BAD_SETTLED", error: "核销占用总额不得低于实际链上退回金额，已拦截防少扣可退额度！" };
  }
  const rawMinBps = Number(o.minAcceptBps);
  const minBps = (Number.isFinite(rawMinBps) && rawMinBps >= 5000 && rawMinBps <= 10000) ? BigInt(Math.floor(rawMinBps)) : 10000n;
  if (backWei * 10000n < reqWei * minBps) {
    return { ok: false, code: "UNDERPAID", error: "该笔退币交易金额低于本笔应退份额，请核对是否贴错了交易号！" };
  }
  const effectiveCapWei = reqWei < maxRefundableWei ? reqWei : maxRefundableWei;
  if (backWei > effectiveCapWei) {
    return { ok: false, code: "OVERPAID", error: "该笔退币交易金额超出本笔份额及链上剩余可退上限，请核对是否贴错了其它用户的退币交易！" };
  }
  if (settledWei > effectiveCapWei) {
    return { ok: false, code: "OVERCAP_SETTLE", error: "核销占用总额超出本笔份额及入场交易链上剩余可退上限，已拦截防误扣同交易其它份额额度！" };
  }
  return { ok: true, code: "OK" };
}

/**
 * 对 Blockscout 拉取的「用户 ↔ 专户」同币种 ERC-20 转账流水做归类，自动识别所有未登记的专户转出记录（防止离线/手动/断网重退）。
 */
export function classifyUserVaultTransfers(items, opts) {
  const o = opts || {};
  const vault = String(o.vault || "").toLowerCase();
  const user = String(o.user || "").toLowerCase();
  const tokenAddr = String(o.tokenAddr || "").toLowerCase();
  const tokenDec = Number(o.tokenDec) || 18;
  const depositAtMs = Number(o.depositAtMs) || 0;
  const recRefundSet = o.recordedRefundTxs instanceof Set ? o.recordedRefundTxs : new Set();
  const recPayoutSet = o.recordedPayoutTxs instanceof Set ? o.recordedPayoutTxs : new Set();
  const recOutWeiByTxTo = (o.recordedOutWeiByTxTo && typeof o.recordedOutWeiByTxTo === "object") ? o.recordedOutWeiByTxTo : null;

  const seenInLog = new Set();
  const seenOutLog = new Set();
  let missingLogIndexCount = 0;
  const inTxs = [];
  const outTxs = [];
  const unrecordedOuts = [];
  let totalInWei = 0n;
  let totalOutWei = 0n;
  let unrecordedOutAfterDepositWei = 0n;
  const outGroups = new Map();

  for (const it of (Array.isArray(items) ? items : [])) {
    const tok = String((it && it.token && (it.token.address_hash || it.token.address)) || "").toLowerCase();
    if (tok !== tokenAddr) continue;
    const from = String((it && it.from && it.from.hash) || "").toLowerCase();
    const to = String((it && it.to && it.to.hash) || "").toLowerCase();
    const tx = String((it && (it.transaction_hash || it.tx_hash)) || "").toLowerCase();
    if (!/^0x[0-9a-f]{64}$/.test(tx)) continue;
    const wei = toBi(it && it.total && it.total.value);
    if (wei <= 0n) continue;
    const tsMs = Date.parse((it && it.timestamp) || "") || 0;
    const amtNum = weiToCleanNum(wei, tokenDec);
    const rawLogIdx = (it && it.log_index !== undefined && it.log_index !== null)
      ? it.log_index
      : ((it && it.logIndex !== undefined && it.logIndex !== null) ? it.logIndex : null);
    const logIdx = rawLogIdx !== null ? String(rawLogIdx).trim() : "";

    if (from === user && to === vault) {
      // Grok L2 Gate：入金与出金统一按 (tx, token, log_index) 去重；log_index 缺失时不再退回整笔 tx 只计一次（保留同交易多笔转入并记录 missingLogIndexCount）！
      if (logIdx) {
        const inKey = tx + ":" + tok + ":idx:" + logIdx;
        if (seenInLog.has(inKey)) continue;
        seenInLog.add(inKey);
      } else {
        missingLogIndexCount++;
      }
      totalInWei += wei;
      inTxs.push({ tx, wei: wei.toString(), amtNum, tsMs });
    } else if (from === vault && to === user) {
      if (logIdx) {
        const lk = tx + ":" + tok + ":idx:" + logIdx;
        if (seenOutLog.has(lk)) continue;
        seenOutLog.add(lk);
      } else {
        missingLogIndexCount++;
      }
      totalOutWei += wei;
      const gKey = tx + ":" + to;
      const g = outGroups.get(gKey);
      if (!g) {
        outGroups.set(gKey, { tx, to, wei, tsMs });
      } else {
        g.wei += wei;
        if (tsMs > 0 && (!g.tsMs || tsMs > g.tsMs)) g.tsMs = tsMs;
      }
    }
  }

  for (const g of outGroups.values()) {
    const afterDeposit = !(depositAtMs > 0 && g.tsMs > 0) || g.tsMs >= depositAtMs - 120000;
    if (recOutWeiByTxTo) {
      // 优先按 (tx, tokenAddr, to) 精准查已核销总额，向下兼容旧 (tx, to) 键
      const tkKey = tokenAddr ? (g.tx + ":" + tokenAddr + ":" + g.to) : "";
      const recPairWei = toBi((tkKey && Object.prototype.hasOwnProperty.call(recOutWeiByTxTo, tkKey))
        ? recOutWeiByTxTo[tkKey]
        : (recOutWeiByTxTo[g.tx + ":" + g.to] || 0n));
      const unrecWei = g.wei > recPairWei ? (g.wei - recPairWei) : 0n;
      const isRecFull = unrecWei === 0n;
      const matchedKind = isRecFull ? "payout_recorded" : (afterDeposit ? "unrecorded_recent" : "unrecorded_old");
      const rec = { tx: g.tx, wei: g.wei.toString(), amtNum: weiToCleanNum(g.wei, tokenDec), tsMs: g.tsMs, matchedKind, afterDeposit };
      outTxs.push(rec);
      if (unrecWei > 0n && afterDeposit) {
        unrecordedOutAfterDepositWei += unrecWei;
        unrecordedOuts.push({ tx: g.tx, wei: unrecWei.toString(), amtNum: weiToCleanNum(unrecWei, tokenDec), tsMs: g.tsMs, matchedKind: "unrecorded_recent", afterDeposit: true });
      }
    } else {
      const isRecRefund = recRefundSet.has(g.tx);
      const isRecPayout = recPayoutSet.has(g.tx);
      const isRecAny = isRecRefund || isRecPayout;
      const matchedKind = isRecRefund ? "refund_recorded" : (isRecPayout ? "payout_recorded" : (afterDeposit ? "unrecorded_recent" : "unrecorded_old"));
      const rec = { tx: g.tx, wei: g.wei.toString(), amtNum: weiToCleanNum(g.wei, tokenDec), tsMs: g.tsMs, matchedKind, afterDeposit };
      outTxs.push(rec);
      if (!isRecAny && afterDeposit) {
        unrecordedOutAfterDepositWei += g.wei;
        unrecordedOuts.push(rec);
      }
    }
  }

  return {
    inTxs,
    outTxs,
    unrecordedOuts,
    totalInWei,
    totalOutWei,
    unrecordedOutAfterDepositWei
  };
}

/**
 * 把规范十进制数或有限数值安全展开成不含科学计数法的十进制字符串；非法值返回 null。
 */
export function normalizeDecimalStr(val) {
  if (val === null || val === undefined) return null;
  let s;
  if (typeof val === "bigint") {
    if (val < 0n) return null;
    return val.toString();
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val) || val < 0) return null;
    s = String(val);
  } else if (typeof val === "string") {
    s = val.trim();
  } else {
    return null;
  }
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) return s;
  // 展开规范科学计数法（如 1e-7、2.5e-6、1e+21），杜绝合法小额被误拒
  const sci = s.match(/^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/);
  if (!sci) return null;
  const ip = sci[1];
  const fp = sci[2] || "";
  const exp = parseInt(sci[3], 10);
  if (!Number.isFinite(exp) || Math.abs(exp) > 36) return null;
  const digits = (ip + fp).replace(/^0+/, "") || "0";
  if (digits === "0") return "0";
  const decPos = ip.length - ((ip + fp).length - digits.length) + exp;
  if (decPos <= 0) {
    return "0." + "0".repeat(-decPos) + digits;
  }
  if (decPos >= digits.length) {
    return digits + "0".repeat(decPos - digits.length);
  }
  return digits.slice(0, decPos) + "." + digits.slice(decPos);
}

/**
 * 确定性把十进制数量转成 BigInt wei（严格整数精度校验：拒绝缺省/非法 decimals、拒绝超出精度的小数截断）。
 */
export function decimalToWei(val, dec) {
  if (typeof dec !== "number" || !Number.isInteger(dec) || dec < 0 || dec > 18) return 0n;
  const s = normalizeDecimalStr(val);
  if (!s) return 0n;
  const parts = s.split(".");
  const ip = parts[0] || "0";
  const fpRaw = (parts[1] || "").replace(/0+$/, "");
  // 严禁静默截断超精度小数位，防止实发金额与账本承诺不一致
  if (fpRaw.length > dec) return 0n;
  const fp = fpRaw.padEnd(dec, "0");
  try {
    const out = BigInt(ip) * (10n ** BigInt(dec)) + (fp ? BigInt(fp) : 0n);
    return out > 0n ? out : 0n;
  } catch (e) {
    return 0n;
  }
}

/**
 * 纯 BigInt 整数格式化为精确十进制字符串（绝不经过浮点运算，保证 paidWei 与展示金额完全等价）。
 */
export function formatWeiExact(wei, dec) {
  if (typeof dec !== "number" || !Number.isInteger(dec) || dec < 0 || dec > 18) return "0";
  const b = toBi(wei);
  if (b <= 0n) return "0";
  if (dec === 0) return b.toString();
  const base = 10n ** BigInt(dec);
  const ip = b / base;
  const fp = (b % base).toString().padStart(dec, "0").replace(/0+$/, "");
  return fp ? (ip.toString() + "." + fp) : ip.toString();
}

/**
 * 严格校验原始 wei 本金字段必须为正整数十进制字符串（供再平衡与退款合并共用，绝不把损坏本金静默当 0n）。
 */
export function validateStrictPositiveWei(val) {
  if (val === undefined || val === null) return { ok: false, wei: 0n };
  const s = String(val).trim();
  if (!/^[0-9]+$/.test(s)) return { ok: false, wei: 0n };
  try {
    const w = BigInt(s);
    if (w <= 0n) return { ok: false, wei: 0n };
    return { ok: true, wei: w };
  } catch (e) {
    return { ok: false, wei: 0n };
  }
}

/**
 * 精确解析 1e6 微单位整数（支持 "0" -> 0n；超精度或非法输入返回 null）。
 */
export function toMicro(val) {
  const s = normalizeDecimalStr(val);
  if (s === null) return null;
  if (/^0(?:\.0+)?$/.test(s)) return 0n;
  const parts = s.split(".");
  const ip = parts[0] || "0";
  const fpRaw = (parts[1] || "").replace(/0+$/, "");
  if (fpRaw.length > 6) return null;
  const fp = fpRaw.padEnd(6, "0");
  try {
    return BigInt(ip) * 1000000n + (fp ? BigInt(fp) : 0n);
  } catch (e) {
    return null;
  }
}

export function microToNum(m) {
  const b = typeof m === "bigint" ? m : toBi(m);
  if (b <= 0n) return 0;
  return Number(b) / 1e6;
}

/**
 * 为某笔分红打款单用纯整数微单位（1e6 BigInt）确定性规划每条用户份额应核减的 paidAil 明细。
 * 严格返回 { ok, credits, targetMicro, allocatedMicro, shortfallMicro, dustWei }，绝不静默丢弃差额。
 */
export function planRewardEntryCredits(entries, userAddr, paidTarget, virtualPaidMicroMap) {
  const userL = String(userAddr || "").toLowerCase();
  let targetMicro = 0n;
  let dustWei = 0n;
  if (paidTarget && typeof paidTarget === "object" && paidTarget.wei !== undefined) {
    const w = toBi(paidTarget.wei);
    const scale = 10n ** 12n;
    targetMicro = w / scale;
    dustWei = w % scale;
  } else {
    const parsed = toMicro(paidTarget);
    targetMicro = parsed !== null ? parsed : 0n;
  }
  if (!userL || targetMicro <= 0n || dustWei !== 0n) {
    return {
      ok: false,
      credits: [],
      targetMicro,
      allocatedMicro: 0n,
      shortfallMicro: targetMicro > 0n ? targetMicro : 0n,
      dustWei
    };
  }
  const vMap = virtualPaidMicroMap && typeof virtualPaidMicroMap === "object" ? virtualPaidMicroMap : {};
  let remMicro = targetMicro;
  let allocatedMicro = 0n;
  const credits = [];
  for (const e of (Array.isArray(entries) ? entries : [])) {
    if (!e || String(e.user || "").toLowerCase() !== userL || remMicro <= 0n) continue;
    const earnedM = toMicro(e.earnedAil || 0);
    const basePaidM = toMicro(e.paidAil || 0);
    if (earnedM === null || basePaidM === null) continue;
    const vAddM = typeof vMap[e.id] === "bigint" ? vMap[e.id] : toBi(vMap[e.id] || 0n);
    const usedM = basePaidM + vAddM;
    const dueM = earnedM > usedM ? (earnedM - usedM) : 0n;
    if (dueM <= 0n) continue;
    const takeM = remMicro < dueM ? remMicro : dueM;
    if (takeM <= 0n) continue;
    credits.push({ entryId: e.id, amtMicro: takeM.toString(), amt: microToNum(takeM) });
    vMap[e.id] = vAddM + takeM;
    allocatedMicro += takeM;
    remMicro -= takeM;
  }
  return {
    ok: remMicro === 0n && allocatedMicro === targetMicro,
    credits,
    targetMicro,
    allocatedMicro,
    shortfallMicro: remMicro,
    dustWei: 0n
  };
}

/**
 * 永久打款防重账本对账（合并逐笔独立权威键 payStatesMap + 索引缓存 payLedger）：
 *  - 凡权威状态为 paid 的记录，强制锁定 payout 为 paid；
 *  - 用纯整数微单位精确补齐 entry.paidAil（检测缺失份额或金额冲突并显式写入 conflicts，绝不静默截断）；
 *  - 对所有非 reward/reinvest 本金打款单（含 exit_principal / partial_release / principal）一律回填 entry.returnTx。
 */
export function reconcileWithPayLedger(entries, payouts, payLedger, payStatesMap, rfLedger) {
  const merged = {};
  const byPayout = (payLedger && payLedger.byPayout && typeof payLedger.byPayout === "object") ? payLedger.byPayout : null;
  if (byPayout) {
    for (const [k, v] of Object.entries(byPayout)) {
      if (v && v.payoutId && (!v.state || v.state === "paid")) merged[k] = v;
    }
  }
  const cancelledMap = {};
  if (payStatesMap && typeof payStatesMap === "object") {
    for (const [k, v] of Object.entries(payStatesMap)) {
      if (v && v.state === "paid" && v.payoutId) merged[k] = v;
      else if (v && v.state === "cancelled") cancelledMap[v.payoutId || k] = v;
    }
  }

  const listE = Array.isArray(entries) ? entries : [];
  const listP = Array.isArray(payouts) ? payouts : [];
  const conflicts = [];
  if (!Object.keys(merged).length) {
    let fixedCanc0 = 0;
    const outP0 = Object.keys(cancelledMap).length
      ? listP.map((py) => {
          if (!py || !py.id || py.status === "paid" || py.status === "cancelled") return py;
          const cr = cancelledMap[py.id];
          if (!cr) return py;
          fixedCanc0++;
          return { ...py, status: "cancelled", cancelReason: cr.cancelReason || "settlement_resync", cancelledAt: cr.at || 0 };
        })
      : listP;
    const seenIds0 = new Set();
    for (const e of listE) {
      if (!e || !e.id) continue;
      const eu = String(e.user || "").toLowerCase();
      if (seenIds0.has(e.id)) {
        conflicts.push({ code: "DUPLICATE_ENTRY_ID", user: eu, entryId: e.id });
      }
      seenIds0.add(e.id);
      const em = toMicro(e.earnedAil || 0);
      const pm = toMicro(e.paidAil || 0);
      if (em === null || pm === null) {
        conflicts.push({ code: "CORRUPT_ENTRY_BAL", user: eu, entryId: e.id });
      } else if (pm > em) {
        conflicts.push({ code: "PAID_EXCEEDS_EARNED", user: eu, entryId: e.id, paidMicro: pm.toString(), earnedMicro: em.toString() });
      } else if (e.paidBy && typeof e.paidBy === "object") {
        let sumPb = 0n;
        for (const pv of Object.values(e.paidBy)) {
          sumPb += (pv && typeof pv === "object" && pv.appliedMicro !== undefined) ? toBi(pv.appliedMicro) : (toMicro(pv) || 0n);
        }
        if (sumPb > pm) {
          conflicts.push({ code: "PAID_LEDGER_DESYNC", user: eu, entryId: e.id, paidBySumMicro: sumPb.toString(), paidAilMicro: pm.toString() });
        }
      }
    }
    return { entries: listE, payouts: outP0, fixedPayouts: fixedCanc0, fixedEntries: 0, conflicts };
  }

  const isHexTx = (s) => /^0x[0-9a-f]{64}$/i.test(String(s || ""));
  let fixedPayouts = 0;
  let fixedEntries = 0;
  const payoutMap = new Map();
  const outP = listP.map((py) => {
    if (!py || !py.id) return py;
    const rec = merged[py.id];
    if (!rec) {
      const cr = cancelledMap[py.id];
      if (cr && py.status !== "paid" && py.status !== "cancelled") {
        fixedPayouts++;
        const cPy = { ...py, status: "cancelled", cancelReason: cr.cancelReason || "settlement_resync", cancelledAt: cr.at || 0 };
        payoutMap.set(py.id, cPy);
        return cPy;
      }
      payoutMap.set(py.id, py);
      return py;
    }
    const recUser = String(rec.to || "").toLowerCase();
    const recTx = String(rec.payTx || "").toLowerCase();
    const pyTx = String(py.payTx || "").toLowerCase();
    const recWei = String(rec.paidWei || "");
    const pyWei = String(py.paidWei || "");
    // 严检已付款记录的身份、交易归属或金额不一致（绝不静默保留错哈希！）
    if (py.status === "paid") {
      if (pyTx && recTx && pyTx !== recTx) {
        conflicts.push({ code: "PAYOUT_TX_MISMATCH", user: recUser, payoutId: py.id, derivedPayTx: pyTx, authoritativePayTx: recTx });
      }
      if (py.to && recUser && String(py.to).toLowerCase() !== recUser) {
        conflicts.push({ code: "PAYOUT_TO_MISMATCH", user: recUser, payoutId: py.id, derivedTo: String(py.to).toLowerCase(), authoritativeTo: recUser });
      }
      if (pyWei && recWei && pyWei !== recWei) {
        conflicts.push({ code: "PAYOUT_WEI_MISMATCH", user: recUser, payoutId: py.id, derivedWei: pyWei, authoritativeWei: recWei });
      }
    }
    const recAmt = rec.paidAmt !== undefined ? rec.paidAmt : py.amt;
    if (py.status !== "paid" || !py.payTx || (recWei && py.paidWei !== recWei)) {
      fixedPayouts++;
      const nextPy = {
        ...py,
        status: "paid",
        payTx: rec.payTx || py.payTx || "",
        paidAt: rec.at || py.paidAt || 0,
        amt: recAmt,
        ...(recWei ? { paidWei: recWei } : {}),
        ...(rec.flaggedBlacklist ? { flaggedBlacklist: true } : {}),
        ...(rec.shortfallMicro && rec.shortfallMicro !== "0" ? { shortfallMicro: rec.shortfallMicro } : {})
      };
      payoutMap.set(py.id, nextPy);
      return nextPy;
    }
    payoutMap.set(py.id, py);
    return py;
  });

  const entryIdx = new Map();
  const rootReinvSet = new Set();
  const rootEntrySet = new Set();
  const seenDupIds = new Set();
  const outE = listE.map((e, i) => {
    if (e && e.id) {
      if (entryIdx.has(e.id) && !seenDupIds.has(e.id)) {
        seenDupIds.add(e.id);
        conflicts.push({ code: "DUPLICATE_ENTRY_ID", user: String(e.user || "").toLowerCase(), entryId: e.id });
      }
      entryIdx.set(e.id, i);
    }
    if (e && e.reinvestId) rootReinvSet.add(String(e.reinvestId));
    if (e && e.rootEntryId) rootEntrySet.add(String(e.rootEntryId));
    return e;
  });
  // 精准收集真正已结清退出的终态份额（严禁把 partial_release 或未付款的 requested 本金单当作整笔复投终态，Astra B12！）
  const refundedEntryMap = new Map();
  if (rfLedger && rfLedger.byEntry) {
    for (const [eid, rfRec] of Object.entries(rfLedger.byEntry)) {
      if (eid && rfRec) refundedEntryMap.set(String(eid), rfRec);
    }
  }
  const paidFullExitMap = new Map();
  const pendingFullExitMap = new Map();
  const isPartialPrincipal = (r, pyRef) => Boolean(
    (r && (r.subKind === "partial_release" || r.kind === "partial_release" || r.partialRelease === true)) ||
    (pyRef && (pyRef.subKind === "partial_release" || pyRef.kind === "partial_release" || pyRef.partialRelease === true))
  );
  for (const r of Object.values(merged)) {
    if (!r || r.kind === "reward" || r.kind === "reinvest") continue;
    const pyRef = r.payoutId ? payoutMap.get(r.payoutId) : null;
    if (isPartialPrincipal(r, pyRef)) continue;
    if (r.entryId) paidFullExitMap.set(String(r.entryId), r);
  }
  for (const p of outP) {
    if (!p || p.kind === "reward" || p.kind === "reinvest") continue;
    if (isPartialPrincipal(p, null)) continue;
    if (p.status === "paid" && p.entryId && !paidFullExitMap.has(String(p.entryId))) {
      paidFullExitMap.set(String(p.entryId), p);
    } else if (p.status === "requested" && p.entryId) {
      pendingFullExitMap.set(String(p.entryId), p);
    }
  }

  const archivedRefs = [];
  for (const rec of Object.values(merged)) {
    if (!rec || !rec.payoutId) continue;
    const recUser = String(rec.to || "").toLowerCase();
    const isLivePayout = payoutMap.has(rec.payoutId) || Boolean(payStatesMap && payStatesMap[rec.payoutId]);
    if (rec.kind === "reward" || rec.kind === "reinvest") {
      // 1) 顶层未分配差额 / dustWei / entryCredits 合计与 paidWei 严格守恒检查（绝不漏报）
      const topShort = toBi(rec.shortfallMicro || 0n);
      const topDust = toBi(rec.dustWei || 0n);
      if (topShort > 0n || topDust > 0n) {
        conflicts.push({
          code: "REWARD_SHORTFALL_UNALLOCATED",
          user: recUser,
          payoutId: rec.payoutId,
          shortfallMicro: topShort.toString(),
          dustWei: topDust.toString()
        });
      }
      const creditsArr = Array.isArray(rec.entryCredits) ? rec.entryCredits : [];
      let sumCrMicro = 0n;
      for (const cr of creditsArr) {
        if (!cr || !cr.entryId) continue;
        const m = cr.amtMicro !== undefined ? toBi(cr.amtMicro) : (toMicro(cr.amt || 0) || 0n);
        if (m > 0n) sumCrMicro += m;
      }
      const paidWeiBi = toBi(rec.paidWei || 0n);
      if (paidWeiBi > 0n && (sumCrMicro + topShort) * (10n ** 12n) + topDust !== paidWeiBi) {
        conflicts.push({
          code: "REWARD_CREDITS_SUM_MISMATCH",
          user: recUser,
          payoutId: rec.payoutId,
          creditsMicro: sumCrMicro.toString(),
          shortfallMicro: topShort.toString(),
          dustWei: topDust.toString(),
          paidWei: paidWeiBi.toString()
        });
      }

      // 2) 先执行分红扣减并统计实际到账微单位（验证 entryId 唯一性、所有者一致、paidBy 与 paidAil 守恒且绝不超额）
      let creditHadShortfall = topShort > 0n || topDust > 0n;
      let actualAppliedMicro = 0n;
      const seenCreditIds = new Set();
      for (const cr of creditsArr) {
        if (!cr || !cr.entryId) continue;
        const crIdStr = String(cr.entryId);
        if (seenCreditIds.has(crIdStr)) {
          conflicts.push({ code: "DUPLICATE_ENTRY_CREDIT", user: recUser, payoutId: rec.payoutId, entryId: crIdStr });
          creditHadShortfall = true;
          continue;
        }
        seenCreditIds.add(crIdStr);
        const reqM = cr.amtMicro !== undefined ? toBi(cr.amtMicro) : (toMicro(cr.amt || 0) || 0n);
        if (reqM <= 0n) continue;
        const idx = entryIdx.get(cr.entryId);
        if (idx === undefined) {
          if (isLivePayout) {
            conflicts.push({ code: "MISSING_ENTRY", user: recUser, payoutId: rec.payoutId, entryId: cr.entryId, expectedMicro: reqM.toString() });
            creditHadShortfall = true;
          } else {
            archivedRefs.push({ payoutId: rec.payoutId, entryId: cr.entryId });
          }
          continue;
        }
        const cur = outE[idx];
        // 严禁把 A 的打款单扣减到 B 名下的份额！
        if (recUser && cur.user && String(cur.user).toLowerCase() !== recUser) {
          conflicts.push({ code: "ENTRY_OWNER_MISMATCH", user: recUser, payoutId: rec.payoutId, entryId: cr.entryId, entryOwner: String(cur.user).toLowerCase() });
          creditHadShortfall = true;
          continue;
        }
        const earnedM = toMicro(cur.earnedAil || 0);
        const curPaidM = toMicro(cur.paidAil || 0);
        if (earnedM === null || curPaidM === null) {
          conflicts.push({ code: "CORRUPT_ENTRY_BAL", user: recUser, payoutId: rec.payoutId, entryId: cr.entryId, expectedMicro: reqM.toString() });
          creditHadShortfall = true;
          continue;
        }
        if (curPaidM > earnedM) {
          conflicts.push({ code: "PAID_EXCEEDS_EARNED", user: recUser, payoutId: rec.payoutId, entryId: cr.entryId, paidMicro: curPaidM.toString(), earnedMicro: earnedM.toString() });
          creditHadShortfall = true;
        }
        const prevMap = (cur.paidBy && typeof cur.paidBy === "object") ? cur.paidBy : null;
        if (prevMap && Object.prototype.hasOwnProperty.call(prevMap, rec.payoutId)) {
          const prevRec = prevMap[rec.payoutId];
          const prevAppM = (prevRec && typeof prevRec === "object" && prevRec.appliedMicro !== undefined)
            ? toBi(prevRec.appliedMicro)
            : (toMicro(prevRec) || 0n);
          actualAppliedMicro += prevAppM;
          if (prevRec && typeof prevRec === "object" && prevRec.shortfallMicro && prevRec.shortfallMicro !== "0") {
            conflicts.push({
              code: "CREDIT_SHORTFALL",
              user: recUser,
              payoutId: rec.payoutId,
              entryId: cr.entryId,
              expectedMicro: String(prevRec.expectedMicro || reqM.toString()),
              appliedMicro: String(prevRec.appliedMicro || "0"),
              shortfallMicro: String(prevRec.shortfallMicro)
            });
            creditHadShortfall = true;
          } else if (prevAppM !== reqM) {
            conflicts.push({
              code: "PAIDBY_AMOUNT_MISMATCH",
              user: recUser,
              payoutId: rec.payoutId,
              entryId: cr.entryId,
              expectedMicro: reqM.toString(),
              appliedMicro: prevAppM.toString()
            });
            creditHadShortfall = true;
          }
          // 交叉校验：paidBy 累计已扣不能大于份额 paidAil（捕获 paidBy=1 但 paidAil=0 的账务脱节）
          let sumPbM = 0n;
          for (const pv of Object.values(prevMap)) {
            sumPbM += (pv && typeof pv === "object" && pv.appliedMicro !== undefined) ? toBi(pv.appliedMicro) : (toMicro(pv) || 0n);
          }
          if (sumPbM > curPaidM) {
            conflicts.push({
              code: "PAID_LEDGER_DESYNC",
              user: recUser,
              payoutId: rec.payoutId,
              entryId: cr.entryId,
              paidBySumMicro: sumPbM.toString(),
              paidAilMicro: curPaidM.toString()
            });
            creditHadShortfall = true;
          }
          continue;
        }
        const dueM = earnedM > curPaidM ? (earnedM - curPaidM) : 0n;
        const addM = reqM <= dueM ? reqM : dueM;
        const shortM = reqM > addM ? (reqM - addM) : 0n;
        actualAppliedMicro += addM;
        if (shortM > 0n) {
          conflicts.push({
            code: "CREDIT_SHORTFALL",
            user: recUser,
            payoutId: rec.payoutId,
            entryId: cr.entryId,
            expectedMicro: reqM.toString(),
            appliedMicro: addM.toString(),
            shortfallMicro: shortM.toString()
          });
          creditHadShortfall = true;
        }
        const paidByVal = shortM > 0n
          ? { applied: microToNum(addM), appliedMicro: addM.toString(), expectedMicro: reqM.toString(), shortfallMicro: shortM.toString() }
          : microToNum(addM);
        outE[idx] = {
          ...cur,
          paidAil: microToNum(curPaidM + addM),
          paidBy: { ...(prevMap || {}), [rec.payoutId]: paidByVal }
        };
        fixedEntries++;
      }

      // 3) 复投目标份额存在性与全量本金守恒核验（逐片段核算存续/已退/已全额退出本金，绝不被 partial_release 或未付 requested 掩盖缺口！）
      if (rec.kind === "reinvest" && rec.entryId) {
        const existsNow = entryIdx.has(rec.entryId) || rootEntrySet.has(String(rec.entryId)) || rootReinvSet.has(String(rec.payoutId));
        const underfunded = creditHadShortfall || (isLivePayout && paidWeiBi > 0n && actualAppliedMicro * (10n ** 12n) < paidWeiBi);
        if (underfunded) {
          conflicts.push({
            code: "REINVEST_UNDERFUNDED",
            user: recUser,
            payoutId: rec.payoutId,
            entryId: rec.entryId,
            appliedMicro: actualAppliedMicro.toString(),
            paidWei: paidWeiBi.toString()
          });
        }
        // 已晋升为权威 paid 的复投，若其目标份额仍停在 reinvest_pending 准备态则自动激活为 queued！
        if (!underfunded) {
          for (let ei = 0; ei < outE.length; ei++) {
            const e = outE[ei];
            if (!e || e.status !== "reinvest_pending") continue;
            if (e.id === rec.entryId || (e.reinvestId && String(e.reinvestId) === String(rec.payoutId))) {
              outE[ei] = { ...e, status: "queued" };
              fixedEntries++;
            }
          }
        }
        // 汇总本复投来源的所有现存片段 + 已裁剪出表的真实已退款/已全额退出片段
        let sumPresentWei = 0n;
        const seenReinvEntryIds = new Set();
        for (const e of outE) {
          if (!e) continue;
          const matchReinv = (e.reinvestId && String(e.reinvestId) === String(rec.payoutId)) ||
            (e.rootEntryId && String(e.rootEntryId) === String(rec.entryId)) ||
            e.id === rec.entryId;
          if (matchReinv) {
            sumPresentWei += toBi(e.amtWei || 0n);
            if (e.id) seenReinvEntryIds.add(String(e.id));
          }
        }
        let trimmedTerminalWei = 0n;
        let hasFullTerminalForRoot = Boolean(rec.reinvestClosed);
        for (const [eid, rfRec] of refundedEntryMap.entries()) {
          if (seenReinvEntryIds.has(eid)) continue;
          const matchRf = (rfRec.reinvestId && String(rfRec.reinvestId) === String(rec.payoutId)) ||
            (rfRec.rootEntryId && String(rfRec.rootEntryId) === String(rec.entryId)) ||
            eid === String(rec.entryId);
          if (matchRf) {
            trimmedTerminalWei += toBi(rfRec.settledWei || rfRec.refundedWei || 0n);
            if (eid === String(rec.entryId)) hasFullTerminalForRoot = true;
          }
        }
        for (const [eid, exRec] of paidFullExitMap.entries()) {
          if (seenReinvEntryIds.has(eid) || refundedEntryMap.has(eid)) continue;
          const matchEx = (exRec.reinvestId && String(exRec.reinvestId) === String(rec.payoutId)) ||
            (exRec.rootEntryId && String(exRec.rootEntryId) === String(rec.entryId)) ||
            eid === String(rec.entryId);
          if (matchEx) {
            trimmedTerminalWei += toBi(exRec.origPrincipalWei || exRec.paidWei || exRec.amtWei || 0n);
            if (eid === String(rec.entryId)) hasFullTerminalForRoot = true;
          }
        }
        // Astra B12：若存在已拆池但尚未打款的 requested 全额退出本金单，绝不把被裁剪的原复投快照复活回 queued（改为标冲突人工核查）！
        let hasPendingFullExit = false;
        for (const [eid, pEx] of pendingFullExitMap.entries()) {
          if (seenReinvEntryIds.has(eid) || refundedEntryMap.has(eid) || paidFullExitMap.has(eid)) continue;
          const matchPend = (pEx.reinvestId && String(pEx.reinvestId) === String(rec.payoutId)) ||
            (pEx.rootEntryId && String(pEx.rootEntryId) === String(rec.entryId)) ||
            eid === String(rec.entryId);
          if (matchPend) { hasPendingFullExit = true; break; }
        }
        const totalAccountedWei = sumPresentWei + trimmedTerminalWei;
        const isFullyTerminated = Boolean(
          rec.reinvestClosed ||
          (!existsNow && (hasFullTerminalForRoot || (paidWeiBi > 0n && trimmedTerminalWei >= paidWeiBi)))
        );

        if (existsNow && paidWeiBi > 0n) {
          if (totalAccountedWei > paidWeiBi) {
            conflicts.push({
              code: "REINVEST_PRINCIPAL_EXCEEDS_PAID",
              user: recUser,
              payoutId: rec.payoutId,
              entryId: rec.entryId,
              principalWei: totalAccountedWei.toString(),
              paidWei: paidWeiBi.toString()
            });
          } else if (isLivePayout && !rec.reinvestClosed && totalAccountedWei < paidWeiBi) {
            conflicts.push({
              code: "REINVEST_PRINCIPAL_SHORTFALL",
              user: recUser,
              payoutId: rec.payoutId,
              entryId: rec.entryId,
              principalWei: totalAccountedWei.toString(),
              paidWei: paidWeiBi.toString()
            });
          }
        }
        if (!existsNow && !isFullyTerminated) {
          if (hasPendingFullExit) {
            conflicts.push({
              code: "TRIMMED_PENDING_EXIT_ENTRY",
              user: recUser,
              payoutId: rec.payoutId,
              entryId: rec.entryId
            });
          } else if (trimmedTerminalWei > 0n) {
            // ChatGPT L2 Gate：存在部分已退款/已退出终态记录时严禁直接恢复完整 reinvestEntry 快照（防止重复计入已结清本金），标冲突待核查！
            conflicts.push({
              code: "REINVEST_PARTIAL_TERMINAL_CONFLICT",
              user: recUser,
              payoutId: rec.payoutId,
              entryId: rec.entryId,
              terminalWei: trimmedTerminalWei.toString(),
              paidWei: paidWeiBi.toString()
            });
          } else if (!underfunded && isLivePayout && rec.reinvestEntry && typeof rec.reinvestEntry === "object" && rec.reinvestEntry.id === rec.entryId) {
            outE.unshift({ ...rec.reinvestEntry, status: "queued", rootEntryId: rec.reinvestEntry.rootEntryId || rec.entryId, reinvestId: rec.reinvestEntry.reinvestId || rec.payoutId, _reconstructedReinvest: true });
            entryIdx.clear();
            outE.forEach((e, i) => { if (e && e.id) entryIdx.set(e.id, i); });
            rootEntrySet.add(String(rec.entryId));
            rootReinvSet.add(String(rec.payoutId));
            fixedEntries++;
          } else if (!underfunded && isLivePayout) {
            conflicts.push({ code: "MISSING_REINVEST_ENTRY", user: recUser, payoutId: rec.payoutId, entryId: rec.entryId });
          } else if (!underfunded) {
            archivedRefs.push({ payoutId: rec.payoutId, entryId: rec.entryId });
          }
        }
      }
    } else if (rec.kind !== "reward" && rec.kind !== "reinvest" && rec.entryId && (isHexTx(rec.payTx) || String(rec.payTx || "").toLowerCase() === "vault-retained")) {
      const idx = entryIdx.get(rec.entryId);
      if (idx !== undefined && outE[idx]) {
        const cur = outE[idx];
        const pyRef = rec.payoutId ? payoutMap.get(rec.payoutId) : null;
        const partial = isPartialPrincipal(rec, pyRef);
        const txL = String(rec.payTx).toLowerCase();
        const prevRets = (cur.returnTxs && typeof cur.returnTxs === "object") ? cur.returnTxs : {};
        const prevRec = prevRets[rec.payoutId];
        const nextSub = partial ? "partial_release" : (rec.subKind || (pyRef && pyRef.subKind) || "exit_principal");
        const needRetMap = !prevRec || prevRec.payTx !== txL || prevRec.subKind !== nextSub;
        if (partial) {
          // Astra R7 B9：partial_release 绝不写入主 returnTx 或 fullPrincipalSettled，防止误判为全额退清而裁剪！同时迁移修复历史污染
          const pollutedPrimary = Boolean(cur.returnTx && String(cur.returnTx).toLowerCase() === txL && !cur.fullPrincipalSettled && !paidFullExitMap.has(String(cur.id)));
          if (needRetMap || pollutedPrimary) {
            outE[idx] = {
              ...cur,
              ...(pollutedPrimary ? { returnTx: "" } : {}),
              returnTxs: { ...prevRets, [rec.payoutId]: { payTx: txL, kind: rec.kind, subKind: "partial_release", paidWei: String(rec.paidWei || "0"), at: rec.at || 0 } }
            };
            fixedEntries++;
          }
        } else {
          // 全额退出本金（含 vault-retained 专户自留终态，Fable R7 W4）统一标记 fullPrincipalSettled: true 并回填主 returnTx 与 returnTxs
          const needPrimaryTx = !cur.returnTx || (cur.returnTx !== txL && !cur.fullPrincipalSettled);
          const needFullFlag = cur.fullPrincipalSettled !== true;
          if (needPrimaryTx || needFullFlag || needRetMap) {
            outE[idx] = {
              ...cur,
              returnTx: txL,
              fullPrincipalSettled: true,
              returnTxs: { ...prevRets, [rec.payoutId]: { payTx: txL, kind: rec.kind, subKind: nextSub, paidWei: String(rec.paidWei || "0"), at: rec.at || 0 } }
            };
            fixedEntries++;
          }
        }
      }
    }
  }

  // 4) 全表全局不变量巡检：捕获任何份额 paidAil > earnedAil 或 paidBy 合计 > paidAil（即使该份额未在本次 merged credits 中被触及）
  const flaggedBalEntries = new Set(conflicts.filter((c) => c && (c.code === "PAID_EXCEEDS_EARNED" || c.code === "PAID_LEDGER_DESYNC") && c.entryId).map((c) => c.code + ":" + c.entryId));
  for (const e of outE) {
    if (!e || !e.id) continue;
    const em = toMicro(e.earnedAil || 0);
    const pm = toMicro(e.paidAil || 0);
    const eu = String(e.user || "").toLowerCase();
    if (em === null || pm === null) continue;
    if (pm > em && !flaggedBalEntries.has("PAID_EXCEEDS_EARNED:" + e.id)) {
      conflicts.push({ code: "PAID_EXCEEDS_EARNED", user: eu, entryId: e.id, paidMicro: pm.toString(), earnedMicro: em.toString() });
    }
    if (e.paidBy && typeof e.paidBy === "object" && !flaggedBalEntries.has("PAID_LEDGER_DESYNC:" + e.id)) {
      let sumPb = 0n;
      for (const pv of Object.values(e.paidBy)) {
        sumPb += (pv && typeof pv === "object" && pv.appliedMicro !== undefined) ? toBi(pv.appliedMicro) : (toMicro(pv) || 0n);
      }
      if (sumPb > pm) {
        conflicts.push({ code: "PAID_LEDGER_DESYNC", user: eu, entryId: e.id, paidBySumMicro: sumPb.toString(), paidAilMicro: pm.toString() });
      }
    }
  }

  return { entries: outE, payouts: outP, fixedPayouts, fixedEntries, conflicts, archivedRefs };
}

/**
 * 严格核验批量/单笔打款（分红/本金）链上回执合法性：
 *  - 强制时间证据完整（payBlockAtMs > 0 且 reqAtMs > 0，仅允许 ≤15 秒节点时钟抖动）；
 *  - 严格精确整数守恒：默认要求 sentWei === alreadyUsedWei + reqWei，禁止短付及未经差异核对的超额绑定。
 */
export function validatePayoutSettlement(opts) {
  const o = opts || {};
  const reqWei = toBi(o.reqWei);
  const sentWei = toBi(o.sentWei);
  const alreadyUsedWei = toBi(o.alreadyUsedWei);
  const reqAtMs = Number(o.reqAtMs) || 0;
  const payBlockAtMs = Number(o.payBlockAtMs) || 0;
  const requireTime = o.requireTime !== false;

  if (reqWei <= 0n) return { ok: false, code: "ZERO_REQ", error: "待打款金额无效（≤ 0），严禁核销" };
  if (requireTime) {
    if (!(payBlockAtMs > 0) || !(reqAtMs > 0)) {
      return { ok: false, code: "MISSING_TIME", error: "缺少完整的链上区块时间或待打款单生成时间，为防误用历史旧交易已暂停核销！" };
    }
    if (payBlockAtMs < reqAtMs - 15000) {
      return { ok: false, code: "OLD_TX", error: "该笔打款交易时间早于待打款单生成时间，严禁拿历史旧交易冒充核销！" };
    }
  }
  const needTotal = alreadyUsedWei + reqWei;
  if (sentWei < needTotal) {
    return {
      ok: false,
      code: "UNDERPAID",
      shortfallWei: (needTotal - sentWei).toString(),
      error: "链上回执实发金额低于本批应付总额，请核对是否贴错交易号！"
    };
  }
  if (sentWei > needTotal && o.allowOverpay !== true) {
    return {
      ok: false,
      code: "OVERPAID",
      overpaidWei: (sentWei - needTotal).toString(),
      error: "链上回执实发金额超出本批应付总额（疑似贴错其它交易或超额打款），已拦截进入差异核对！"
    };
  }
  return {
    ok: true,
    code: "OK",
    exactWei: reqWei.toString(),
    overpaidWei: sentWei > needTotal ? (sentWei - needTotal).toString() : "0"
  };
}

// ⚡ 零托管、无管理员、零存储 ERC20 一键批量发送合约（contracts/AilgnsBatchTransfer.sol，solc 0.8.26 / paris / runs=200）
export const BATCH_TRANSFER = {
  selector: "0x4885b254",
  maxChunk: 25,
  maxPayoutChunk: 10,
  bytecode: "0x6080604052348015600f57600080fd5b506104ca8061001f6000396000f3fe608060405234801561001057600080fd5b506004361061002b5760003560e01c80634885b25414610030575b600080fd5b61004361003e36600461035e565b610045565b005b826001600160a01b03861661008e5760405162461bcd60e51b815260206004820152600a6024820152692d22a927afaa27a5a2a760b11b60448201526064015b60405180910390fd5b60008111801561009f575060648111155b80156100aa57508082145b6100e05760405162461bcd60e51b81526020600482015260076024820152662120a22fa622a760c91b6044820152606401610085565b6000805b828110156102a6576000878783818110610100576101006103e4565b905060200201602081019061011591906103fa565b9050600086868481811061012b5761012b6103e4565b60200291909101359150506001600160a01b0382161580159061014e5750600081115b6101855760405162461bcd60e51b81526020600482015260086024820152674241445f4954454d60c01b6044820152606401610085565b604080513360248201526001600160a01b038481166044830152606480830185905283518084039091018152608490920183526020820180516001600160e01b03166323b872dd60e01b17905291516000928392908e16916101e7919061041c565b6000604051808303816000865af19150503d8060008114610224576040519150601f19603f3d011682016040523d82523d6000602084013e610229565b606091505b5091509150818015610253575080511580610253575080806020019051810190610253919061044b565b61028b5760405162461bcd60e51b81526020600482015260096024820152681611915497d190525360ba1b6044820152606401610085565b610295838761046d565b9550846001019450505050506100e4565b50604080518381526020810183905233916001600160a01b038a16917fbd6ef725dab39d809b8261b5d1aebf4cdbbda52961181039f6e4629a1584735c910160405180910390a350505050505050565b80356001600160a01b038116811461030d57600080fd5b919050565b60008083601f84011261032457600080fd5b50813567ffffffffffffffff81111561033c57600080fd5b6020830191508360208260051b850101111561035757600080fd5b9250929050565b60008060008060006060868803121561037657600080fd5b61037f866102f6565b9450602086013567ffffffffffffffff81111561039b57600080fd5b6103a788828901610312565b909550935050604086013567ffffffffffffffff8111156103c757600080fd5b6103d388828901610312565b969995985093965092949392505050565b634e487b7160e01b600052603260045260246000fd5b60006020828403121561040c57600080fd5b610415826102f6565b9392505050565b6000825160005b8181101561043d5760208186018101518583015201610423565b506000920191825250919050565b60006020828403121561045d57600080fd5b8151801515811461041557600080fd5b8082018082111561048e57634e487b7160e01b600052601160045260246000fd5b9291505056fea2646970667358221220133ed4b1ea3fe3c9bda32b8718376083e70d3345beb3f85c816be554c41bc52864736f6c634300081a0033",
  deployedBytecode: "0x608060405234801561001057600080fd5b506004361061002b5760003560e01c80634885b25414610030575b600080fd5b61004361003e36600461035e565b610045565b005b826001600160a01b03861661008e5760405162461bcd60e51b815260206004820152600a6024820152692d22a927afaa27a5a2a760b11b60448201526064015b60405180910390fd5b60008111801561009f575060648111155b80156100aa57508082145b6100e05760405162461bcd60e51b81526020600482015260076024820152662120a22fa622a760c91b6044820152606401610085565b6000805b828110156102a6576000878783818110610100576101006103e4565b905060200201602081019061011591906103fa565b9050600086868481811061012b5761012b6103e4565b60200291909101359150506001600160a01b0382161580159061014e5750600081115b6101855760405162461bcd60e51b81526020600482015260086024820152674241445f4954454d60c01b6044820152606401610085565b604080513360248201526001600160a01b038481166044830152606480830185905283518084039091018152608490920183526020820180516001600160e01b03166323b872dd60e01b17905291516000928392908e16916101e7919061041c565b6000604051808303816000865af19150503d8060008114610224576040519150601f19603f3d011682016040523d82523d6000602084013e610229565b606091505b5091509150818015610253575080511580610253575080806020019051810190610253919061044b565b61028b5760405162461bcd60e51b81526020600482015260096024820152681611915497d190525360ba1b6044820152606401610085565b610295838761046d565b9550846001019450505050506100e4565b50604080518381526020810183905233916001600160a01b038a16917fbd6ef725dab39d809b8261b5d1aebf4cdbbda52961181039f6e4629a1584735c910160405180910390a350505050505050565b80356001600160a01b038116811461030d57600080fd5b919050565b60008083601f84011261032457600080fd5b50813567ffffffffffffffff81111561033c57600080fd5b6020830191508360208260051b850101111561035757600080fd5b9250929050565b60008060008060006060868803121561037657600080fd5b61037f866102f6565b9450602086013567ffffffffffffffff81111561039b57600080fd5b6103a788828901610312565b909550935050604086013567ffffffffffffffff8111156103c757600080fd5b6103d388828901610312565b969995985093965092949392505050565b634e487b7160e01b600052603260045260246000fd5b60006020828403121561040c57600080fd5b610415826102f6565b9392505050565b6000825160005b8181101561043d5760208186018101518583015201610423565b506000920191825250919050565b60006020828403121561045d57600080fd5b8151801515811461041557600080fd5b8082018082111561048e57634e487b7160e01b600052601160045260246000fd5b9291505056fea2646970667358221220133ed4b1ea3fe3c9bda32b8718376083e70d3345beb3f85c816be554c41bc52864736f6c634300081a0033"
};

// 🛡️ 零托管、无管理员、链上订单级永久防重批量/单笔发送合约 V2（contracts/AilgnsBatchTransferV2.sol，solc 0.8.26 / paris / runs=200）
export const BATCH_TRANSFER_V2 = {
  selector: "0xc824bdee",
  executedOrderSel: "0x9b92d549",
  isExecutedBatchSel: "0xf9f3dd74",
  orderTransferredTopic: "0xe6659b5a92a89562a7f091ee8d0d6c7c599b2897bf4caadbef5871a605f69ce7",
  maxChunk: 100,
  maxPayoutChunk: 100,
  bytecode: "0x60806040526001600055348015601457600080fd5b50610903806100246000396000f3fe608060405234801561001057600080fd5b50600436106100415760003560e01c80639b92d54914610046578063c824bdee14610089578063f9f3dd741461009e575b600080fd5b610074610054366004610642565b600160209081526000928352604080842090915290825290205460ff1681565b60405190151581526020015b60405180910390f35b61009c6100973660046106b8565b6100be565b005b6100b16100ac36600461076f565b610552565b60405161008091906107c2565b6000546001146101015760405162461bcd60e51b815260206004820152600960248201526814915153951490539560ba1b60448201526064015b60405180910390fd5b6002600055846001600160a01b0388161580159061012957506000886001600160a01b03163b115b6101655760405162461bcd60e51b815260206004820152600d60248201526c4e4f5f544f4b454e5f434f444560981b60448201526064016100f8565b600081118015610176575060648111155b801561018157508084145b801561018c57508082145b6101c25760405162461bcd60e51b81526020600482015260076024820152662120a22fa622a760c91b60448201526064016100f8565b6000805b828110156104fb5760008989838181106101e2576101e2610807565b90506020020135905060008888848181106101ff576101ff610807565b9050602002016020810190610214919061081d565b9050600087878581811061022a5761022a610807565b6020029190910135915050821580159061024c57506001600160a01b03821615155b801561026157506001600160a01b0382163014155b801561026d5750600081115b6102a45760405162461bcd60e51b81526020600482015260086024820152674241445f4954454d60c01b60448201526064016100f8565b33600090815260016020908152604080832086845290915290205460ff16156103045760405162461bcd60e51b815260206004820152601260248201527113d491115497d053149150511657d410525160721b60448201526064016100f8565b6001806000336001600160a01b03166001600160a01b03168152602001908152602001600020600085815260200190815260200160002060006101000a81548160ff0219169083151502179055506000808e6001600160a01b03166323b872dd60e01b33868660405160240161039b939291906001600160a01b039384168152919092166020820152604081019190915260600190565b60408051601f198184030181529181526020820180516001600160e01b03166001600160e01b03199094169390931790925290516103d9919061083f565b6000604051808303816000865af19150503d8060008114610416576040519150601f19603f3d011682016040523d82523d6000602084013e61041b565b606091505b5091509150818015610445575080511580610445575080806020019051810190610445919061086e565b61047d5760405162461bcd60e51b81526020600482015260096024820152681611915497d190525360ba1b60448201526064016100f8565b848f6001600160a01b0316336001600160a01b03167fe6659b5a92a89562a7f091ee8d0d6c7c599b2897bf4caadbef5871a605f69ce787876040516104d79291906001600160a01b03929092168252602082015260400190565b60405180910390a46104e98388610890565b965085600101955050505050506101c6565b50604080518381526020810183905233916001600160a01b038c16917f6f86247a2f40c63f938d71a64ed26ef1299762903b61df1d5fc9391a197ea752910160405180910390a35050600160005550505050505050565b6060818067ffffffffffffffff81111561056e5761056e6108b7565b604051908082528060200260200182016040528015610597578160200160208202803683370190505b50915060005b8181101561061d576001600160a01b0386166000908152600160205260408120908686848181106105d0576105d0610807565b90506020020135815260200190815260200160002060009054906101000a900460ff1683828151811061060557610605610807565b9115156020928302919091019091015260010161059d565b50509392505050565b80356001600160a01b038116811461063d57600080fd5b919050565b6000806040838503121561065557600080fd5b61065e83610626565b946020939093013593505050565b60008083601f84011261067e57600080fd5b50813567ffffffffffffffff81111561069657600080fd5b6020830191508360208260051b85010111156106b157600080fd5b9250929050565b60008060008060008060006080888a0312156106d357600080fd5b6106dc88610626565b9650602088013567ffffffffffffffff8111156106f857600080fd5b6107048a828b0161066c565b909750955050604088013567ffffffffffffffff81111561072457600080fd5b6107308a828b0161066c565b909550935050606088013567ffffffffffffffff81111561075057600080fd5b61075c8a828b0161066c565b989b979a50959850939692959293505050565b60008060006040848603121561078457600080fd5b61078d84610626565b9250602084013567ffffffffffffffff8111156107a957600080fd5b6107b58682870161066c565b9497909650939450505050565b602080825282518282018190526000918401906040840190835b818110156107fc57835115158352602093840193909201916001016107dc565b509095945050505050565b634e487b7160e01b600052603260045260246000fd5b60006020828403121561082f57600080fd5b61083882610626565b9392505050565b6000825160005b818110156108605760208186018101518583015201610846565b506000920191825250919050565b60006020828403121561088057600080fd5b8151801515811461083857600080fd5b808201808211156108b157634e487b7160e01b600052601160045260246000fd5b92915050565b634e487b7160e01b600052604160045260246000fdfea26469706673582212205d7c57403349c3d725934158b2c24f0033744957438e2f9f96c72b2e756debf364736f6c634300081a0033",
  deployedBytecode: "0x608060405234801561001057600080fd5b50600436106100415760003560e01c80639b92d54914610046578063c824bdee14610089578063f9f3dd741461009e575b600080fd5b610074610054366004610642565b600160209081526000928352604080842090915290825290205460ff1681565b60405190151581526020015b60405180910390f35b61009c6100973660046106b8565b6100be565b005b6100b16100ac36600461076f565b610552565b60405161008091906107c2565b6000546001146101015760405162461bcd60e51b815260206004820152600960248201526814915153951490539560ba1b60448201526064015b60405180910390fd5b6002600055846001600160a01b0388161580159061012957506000886001600160a01b03163b115b6101655760405162461bcd60e51b815260206004820152600d60248201526c4e4f5f544f4b454e5f434f444560981b60448201526064016100f8565b600081118015610176575060648111155b801561018157508084145b801561018c57508082145b6101c25760405162461bcd60e51b81526020600482015260076024820152662120a22fa622a760c91b60448201526064016100f8565b6000805b828110156104fb5760008989838181106101e2576101e2610807565b90506020020135905060008888848181106101ff576101ff610807565b9050602002016020810190610214919061081d565b9050600087878581811061022a5761022a610807565b6020029190910135915050821580159061024c57506001600160a01b03821615155b801561026157506001600160a01b0382163014155b801561026d5750600081115b6102a45760405162461bcd60e51b81526020600482015260086024820152674241445f4954454d60c01b60448201526064016100f8565b33600090815260016020908152604080832086845290915290205460ff16156103045760405162461bcd60e51b815260206004820152601260248201527113d491115497d053149150511657d410525160721b60448201526064016100f8565b6001806000336001600160a01b03166001600160a01b03168152602001908152602001600020600085815260200190815260200160002060006101000a81548160ff0219169083151502179055506000808e6001600160a01b03166323b872dd60e01b33868660405160240161039b939291906001600160a01b039384168152919092166020820152604081019190915260600190565b60408051601f198184030181529181526020820180516001600160e01b03166001600160e01b03199094169390931790925290516103d9919061083f565b6000604051808303816000865af19150503d8060008114610416576040519150601f19603f3d011682016040523d82523d6000602084013e61041b565b606091505b5091509150818015610445575080511580610445575080806020019051810190610445919061086e565b61047d5760405162461bcd60e51b81526020600482015260096024820152681611915497d190525360ba1b60448201526064016100f8565b848f6001600160a01b0316336001600160a01b03167fe6659b5a92a89562a7f091ee8d0d6c7c599b2897bf4caadbef5871a605f69ce787876040516104d79291906001600160a01b03929092168252602082015260400190565b60405180910390a46104e98388610890565b965085600101955050505050506101c6565b50604080518381526020810183905233916001600160a01b038c16917f6f86247a2f40c63f938d71a64ed26ef1299762903b61df1d5fc9391a197ea752910160405180910390a35050600160005550505050505050565b6060818067ffffffffffffffff81111561056e5761056e6108b7565b604051908082528060200260200182016040528015610597578160200160208202803683370190505b50915060005b8181101561061d576001600160a01b0386166000908152600160205260408120908686848181106105d0576105d0610807565b90506020020135815260200190815260200160002060009054906101000a900460ff1683828151811061060557610605610807565b9115156020928302919091019091015260010161059d565b50509392505050565b80356001600160a01b038116811461063d57600080fd5b919050565b6000806040838503121561065557600080fd5b61065e83610626565b946020939093013593505050565b60008083601f84011261067e57600080fd5b50813567ffffffffffffffff81111561069657600080fd5b6020830191508360208260051b85010111156106b157600080fd5b9250929050565b60008060008060008060006080888a0312156106d357600080fd5b6106dc88610626565b9650602088013567ffffffffffffffff8111156106f857600080fd5b6107048a828b0161066c565b909750955050604088013567ffffffffffffffff81111561072457600080fd5b6107308a828b0161066c565b909550935050606088013567ffffffffffffffff81111561075057600080fd5b61075c8a828b0161066c565b989b979a50959850939692959293505050565b60008060006040848603121561078457600080fd5b61078d84610626565b9250602084013567ffffffffffffffff8111156107a957600080fd5b6107b58682870161066c565b9497909650939450505050565b602080825282518282018190526000918401906040840190835b818110156107fc57835115158352602093840193909201916001016107dc565b509095945050505050565b634e487b7160e01b600052603260045260246000fd5b60006020828403121561082f57600080fd5b61083882610626565b9392505050565b6000825160005b818110156108605760208186018101518583015201610846565b506000920191825250919050565b60006020828403121561088057600080fd5b8151801515811461083857600080fd5b808201808211156108b157634e487b7160e01b600052601160045260246000fd5b92915050565b634e487b7160e01b600052604160045260246000fdfea26469706673582212205d7c57403349c3d725934158b2c24f0033744957438e2f9f96c72b2e756debf364736f6c634300081a0033"
};
