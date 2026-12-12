// 🤝 撮合 LP v2 核心配置与纯数学引擎（三币分期拼车 · 满额统一发车 · 满 30 天默认自动续期 · 每 3 天统一结算/撤出）
// 纯普通 EOA 专户直连官方 HelixRouter / GaugeLPManager / Turbine，零自定义托管合约，全链路链上回执核验。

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
  // 涡轮与周转成本先扣比例（基点：350 = 3.5%，范围 2.5% ~ 5.0%）
  defaultRecoupBps: 350,
  minRecoupBps: 250,
  maxRecoupBps: 500,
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

/**
 * 3 天统一结算：先扣实际涡轮与周转成本，剩余净收益按 50%（AiLGNS 端）/ 40%（对方单币端）/ 10%（平台）精确拆分。
 * 严格守恒：recoupAil + ailSideTotal + tokBSideTotal + platTotal <= grossAil（绝不透支 1 毫厘）。
 */
export function splitBatchSettlement(grossAil, recoupBps, activeEntries) {
  const gross = r6(grossAil);
  const bps = Math.max(LPMATCH.minRecoupBps, Math.min(LPMATCH.maxRecoupBps, Math.round(Number(recoupBps) || LPMATCH.defaultRecoupBps)));
  const recoupAil = Math.min(gross, c6(gross * bps / 10000));
  const netAil = r6(Math.max(0, gross - recoupAil));

  const ailCap = r6(netAil * LPMATCH.ailSideBps / 10000);
  const tokBCap = r6(netAil * LPMATCH.tokBSideBps / 10000);

  const ailList = (activeEntries || []).filter((e) => e.side === "ail" && toBi(e.lpShares) > 0n);
  const bList = (activeEntries || []).filter((e) => e.side === "tokB" && toBi(e.lpShares) > 0n);

  function allocSide(list, cap) {
    let sumW = 0n;
    for (const e of list) sumW += toBi(e.lpShares);
    if (sumW <= 0n || cap <= 0) return { total: 0, allocs: [] };
    const capMicro = BigInt(Math.floor(cap * 1e6 + 1e-9));
    let usedMicro = 0n;
    const allocs = [];
    for (const e of list) {
      const w = toBi(e.lpShares);
      const shareMicro = (capMicro * w) / sumW;
      if (shareMicro > 0n) {
        usedMicro += shareMicro;
        allocs.push({ entryId: e.id, batchId: e.batchId, side: e.side, user: String(e.user || "").toLowerCase(), amt: Number(shareMicro) / 1e6 });
      }
    }
    return { total: Number(usedMicro) / 1e6, allocs };
  }

  const left = allocSide(ailList, ailCap);
  const right = allocSide(bList, tokBCap);
  // 若某侧暂时无记录（理论上不会，双边同进同出），未分配部分留在平台池中防丢账
  const platTotal = r6(Math.max(0, netAil - left.total - right.total));

  return {
    grossAil: gross,
    recoupBps: bps,
    recoupAil,
    netAil,
    ailSideTotal: left.total,
    tokBSideTotal: right.total,
    // 兼容旧统计字段
    custTotal: r6(left.total + right.total),
    leadTotal: left.total,
    platTotal,
    entryCount: left.allocs.length + right.allocs.length,
    allocs: left.allocs.concat(right.allocs)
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

/**
 * 按实际拆池得到的 (ailOutNum, tokBOutNum)，计算每笔应退回的单币明细与留池份额新权重。
 */
export function distributeBatchExit(plan, activeEntries, exitIdsSet, ailOutNum, tokBOutNum, tokBDec) {
  const dpA = 6, dpB = tokBDec === 9 ? 2 : 6;
  const scaleA = BigInt(10 ** dpA), scaleB = BigInt(10 ** dpB);
  const ailOutScaled = BigInt(Math.floor((Number(ailOutNum) || 0) * Math.pow(10, dpA) + 1e-9));
  const bOutScaled = BigInt(Math.floor((Number(tokBOutNum) || 0) * Math.pow(10, dpB) + 1e-9));

  function settleSide(side, outScaled, scale, totalLp, exitLp) {
    const list = (activeEntries || []).filter((e) => e.side === side && toBi(e.lpShares) > 0n);
    const payouts = [];
    const updates = [];
    if (!list.length || totalLp <= 0n) return { payouts, updates };

    if (plan.fullExit) {
      for (const e of list) {
        const w = toBi(e.lpShares);
        const amt = Number((outScaled * w) / totalLp) / Number(scale);
        payouts.push({ entryId: e.id, user: String(e.user || "").toLowerCase(), side, kind: "exit_principal", amt });
        updates.push({ entryId: e.id, status: "exited", newLpShares: "0", returnedAmt: amt });
      }
      return { payouts, updates };
    }

    // 占整池本次撤出的比例：plan.exitLp / (plan.exitLp + plan.remainingLp)
    const batchLp = plan.exitLp + plan.remainingLp;
    // 理论本次应撤出的己方 LP 份额 = totalLp * plan.exitLp / batchLp
    const sideWithdrawnLp = (totalLp * plan.exitLp) / batchLp;
    const extraReleaseLp = sideWithdrawnLp > exitLp ? (sideWithdrawnLp - exitLp) : 0n;
    const stayList = list.filter((e) => !exitIdsSet.has(e.id));
    let stayTotalLp = 0n;
    for (const e of stayList) stayTotalLp += toBi(e.lpShares);

    // 1) 主动申请撤出的人：按其在 sideWithdrawnLp 中的份额拿走对应的拆池单币并彻底退出
    const denom = sideWithdrawnLp > 0n ? sideWithdrawnLp : exitLp;
    for (const e of list) {
      if (!exitIdsSet.has(e.id)) continue;
      const w = toBi(e.lpShares);
      const amt = denom > 0n ? Number((outScaled * w) / denom) / Number(scale) : 0;
      payouts.push({ entryId: e.id, user: String(e.user || "").toLowerCase(), side, kind: "exit_principal", amt });
      updates.push({ entryId: e.id, status: "exited", newLpShares: "0", returnedAmt: amt });
    }

    // 2) 留池续期的人：若另一边撤出更多导致己方顺带释放了 extraReleaseLp，则等比例把释放出的单币退给留池人，并将 lpShares 同步缩至 plan.remainingLp 基准
    for (const e of stayList) {
      const w = toBi(e.lpShares);
      const newW = stayTotalLp > 0n ? (plan.remainingLp * w) / stayTotalLp : 0n;
      let releaseAmt = 0;
      if (extraReleaseLp > 0n && denom > 0n && stayTotalLp > 0n) {
        const myReleaseW = (extraReleaseLp * w) / stayTotalLp;
        releaseAmt = Number((outScaled * myReleaseW) / denom) / Number(scale);
        if (releaseAmt > 0) {
          payouts.push({ entryId: e.id, user: String(e.user || "").toLowerCase(), side, kind: "partial_release", amt: releaseAmt });
        }
      }
      updates.push({ entryId: e.id, status: "active", newLpShares: newW.toString(), returnedAmt: releaseAmt });
    }
    return { payouts, updates };
  }

  const left = settleSide("ail", ailOutScaled, scaleA, plan.ailTotalLp, plan.ailExitLp);
  const right = settleSide("tokB", bOutScaled, scaleB, plan.bTotalLp, plan.bExitLp);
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
export function adminText(addr, action, ref, ts) {
  return "AiLGNS 撮合 LP · 管理确认\n操作钱包：" + String(addr || "").toLowerCase() + "\n动作：" + String(action || "") + "\n单号：" + String(ref || "-") + "\n时间：" + ts;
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

  // 全额（容忍 0.5% 加池滑点余量）
  if (effUsed * 1000n >= sumW * 995n) {
    const activeUpdates = ordered.map((e) => ({
      entryId: e.id,
      lpShares: ((toBi(e.amtWei) * lp) / sumW).toString(),
      split: false
    }));
    return { partial: false, activeUpdates, rolloverNewEntries: [], rolloverMoves: [], matchedWei: sumW, excessWei: 0n };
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
        id: e.id + "-R",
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
  const activeUpdates = totalMatchedW > 0n
    ? matched.map((m) => ({
        entryId: m.e.id,
        lpShares: ((m.matchedWei * lp) / totalMatchedW).toString(),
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
    excessWei: sumW - totalMatchedW
  };
}

/**
 * 统一跨池智能自动撮合：把所有排队中的 AiLGNS（客户存入 + 专户余额）按优先池顺序自动配对各期右端（gLGNS / LGNS），
 * 优先配满第一梯队池子，剩余自动补足后续池子，超额部分停留在第一梯队池待后续右端进场。纯函数、无副作用、完全幂等。
 */
export function rebalanceQueuedAil(batches, entries, chain, cfg) {
  const listB = Array.isArray(batches) ? batches : [];
  const listE = Array.isArray(entries) ? entries : [];
  const priority = (cfg && cfg.matchPriority === "apr_first") ? "apr_first" : "lgns_first";
  const openBatches = listB.filter((b) => b && b.status === "open");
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

  const keepEntries = [];
  const rawQueuedAil = [];
  for (const e of listE) {
    if (e && e.status === "queued" && e.side === "ail" && openIds.has(e.batchId)) {
      rawQueuedAil.push(e);
    } else if (e) {
      keepEntries.push(e);
    }
  }

  const stripSplitSuffix = (id) => String(id || "").replace(/-M\d+$/, "");
  const keepIds = new Set(keepEntries.map((x) => x && x.id).filter(Boolean));
  const custMap = new Map();
  let vaultEntry = null;
  const ailPx = (chain && chain.ailPx) || 900;

  for (const e of rawQueuedAil) {
    const w = toBi(e.amtWei);
    if (w <= 0n) continue;
    const tx = String(e.depositTx || "").toLowerCase();
    const isVault = tx === "vault-balance";
    if (isVault) {
      if (!vaultEntry) {
        const vBase = stripSplitSuffix(e.id) || "EN-VLT";
        vaultEntry = {
          ...e,
          id: keepIds.has(vBase) ? e.id : vBase,
          amtWei: w.toString(),
          sideDaiAtJoin: Number(e.sideDaiAtJoin) || 0,
          depositAt: Number(e.depositAt) || 0,
          _isVault: 1
        };
      } else {
        const nw = toBi(vaultEntry.amtWei) + w;
        vaultEntry.amtWei = nw.toString();
        vaultEntry.sideDaiAtJoin = Math.round(((Number(vaultEntry.sideDaiAtJoin) || 0) + (Number(e.sideDaiAtJoin) || 0)) * 100) / 100;
        const da = Number(e.depositAt) || 0;
        if (da > 0 && (vaultEntry.depositAt <= 0 || da < vaultEntry.depositAt)) vaultEntry.depositAt = da;
      }
    } else {
      const baseId = stripSplitSuffix(e.id);
      const safeId = keepIds.has(baseId) ? e.id : baseId;
      const key = tx ? ("tx:" + tx) : ("id:" + safeId);
      const cur = custMap.get(key);
      if (!cur) {
        custMap.set(key, {
          ...e,
          id: safeId,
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
      }
    }
  }

  const custCanon = Array.from(custMap.values());
  let totalCustWei = 0n;
  for (const c of custCanon) totalCustWei += toBi(c.amtWei);
  // 发车前已申请退款（refund_requested）的客户 AiLGNS 仍在专户里待退，绝不能被误当作专户空闲余额去自动配池
  let refundCustWei = 0n;
  for (const e of keepEntries) {
    if (e && e.status === "refund_requested" && e.side === "ail" && String(e.depositTx || "").toLowerCase() !== "vault-balance") {
      refundCustWei += toBi(e.amtWei);
    }
  }

  const demands = orderedOpen.map((bt) => {
    let bQWei = 0n;
    for (const e of keepEntries) {
      if (e.batchId === bt.id && e.status === "queued" && e.side === "tokB") bQWei += toBi(e.amtWei);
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
  if (chain && chain.vault) {
    const vaultBalWei = BigInt(Math.floor(Math.max(0, Number(chain.vault.ailBal) || 0) * 1e6 + 1e-9)) * (10n ** 12n);
    const reservedCustWei = totalCustWei + refundCustWei;
    const maxVaultWei = vaultBalWei > reservedCustWei ? (vaultBalWei - reservedCustWei) : 0n;
    let existingVaultWei = vaultEntry ? toBi(vaultEntry.amtWei) : 0n;
    let totalDemandWei = 0n;
    for (const d of demands) totalDemandWei += d.needAilWei;

    if (existingVaultWei > maxVaultWei) {
      existingVaultWei = maxVaultWei;
      if (existingVaultWei < 10n ** 14n) {
        vaultEntry = null;
      } else if (vaultEntry) {
        const num = weiToCleanNum(existingVaultWei, 18);
        vaultEntry.amtWei = existingVaultWei.toString();
        vaultEntry.amtNum = num;
        vaultEntry.sideDaiAtJoin = Math.round(num * ailPx * 100) / 100;
      }
    } else if ((!cfg || cfg.autoMatchVault !== false) && totalDemandWei > (totalCustWei + existingVaultWei) && maxVaultWei > existingVaultWei) {
      const deficitWei = totalDemandWei - (totalCustWei + existingVaultWei);
      const freeExtraWei = maxVaultWei - existingVaultWei;
      const addWei = deficitWei < freeExtraWei ? deficitWei : freeExtraWei;
      if (addWei >= 10n ** 14n) {
        const nextVW = existingVaultWei + addWei;
        const nextVNum = weiToCleanNum(nextVW, 18);
        if (vaultEntry) {
          vaultEntry.amtWei = nextVW.toString();
          vaultEntry.amtNum = nextVNum;
          vaultEntry.sideDaiAtJoin = Math.round(nextVNum * ailPx * 100) / 100;
        } else {
          vaultEntry = {
            id: "EN-VLT",
            batchId: orderedOpen[0].id,
            poolId: orderedOpen[0].poolId,
            side: "ail",
            tokenSym: "AiLGNS",
            tokenAddr: LPMATCH.tokens.ailgns.addr,
            tokenDec: 18,
            user: String((cfg && (cfg.leader || cfg.vault)) || LPMATCH.defaultVault).toLowerCase(),
            amtWei: nextVW.toString(),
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
          };
        }
        autoAddedVaultWei = addWei;
      }
    }
  }

  const canonicalQueue = custCanon.concat(vaultEntry ? [vaultEntry] : []);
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

  for (let i = 0; i < canonicalQueue.length; i++) {
    const rawBase = canonicalQueue[i];
    const { _isVault, ...base } = rawBase;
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
      const id = k === 0 ? base.id : (base.id + "-M" + (k + 1));
      const num = weiToCleanNum(w, 18);
      allocatedAilEntries.push({
        ...base,
        id,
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
      allocations
    },
    changed
  };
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

  const seenIn = new Set();
  const seenOut = new Set();
  const inTxs = [];
  const outTxs = [];
  const unrecordedOuts = [];
  let totalInWei = 0n;
  let totalOutWei = 0n;
  let unrecordedOutAfterDepositWei = 0n;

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

    if (from === user && to === vault) {
      if (seenIn.has(tx)) continue;
      seenIn.add(tx);
      totalInWei += wei;
      inTxs.push({ tx, wei: wei.toString(), amtNum, tsMs });
    } else if (from === vault && to === user) {
      if (seenOut.has(tx)) continue;
      seenOut.add(tx);
      totalOutWei += wei;
      const isRecRefund = recRefundSet.has(tx);
      const isRecPayout = recPayoutSet.has(tx);
      const afterDeposit = !(depositAtMs > 0 && tsMs > 0) || tsMs >= depositAtMs - 120000;
      const matchedKind = isRecRefund ? "refund_recorded" : (isRecPayout ? "payout_recorded" : (afterDeposit ? "unrecorded_recent" : "unrecorded_old"));
      const rec = { tx, wei: wei.toString(), amtNum, tsMs, matchedKind, afterDeposit };
      outTxs.push(rec);
      if (!isRecRefund && !isRecPayout && afterDeposit) {
        unrecordedOutAfterDepositWei += wei;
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

// ⚡ 零托管、无管理员、零存储 ERC20 一键批量发送合约（contracts/AilgnsBatchTransfer.sol，solc 0.8.26 / paris / runs=200）
export const BATCH_TRANSFER = {
  selector: "0x4885b254",
  maxChunk: 25,
  bytecode: "0x6080604052348015600f57600080fd5b506104ca8061001f6000396000f3fe608060405234801561001057600080fd5b506004361061002b5760003560e01c80634885b25414610030575b600080fd5b61004361003e36600461035e565b610045565b005b826001600160a01b03861661008e5760405162461bcd60e51b815260206004820152600a6024820152692d22a927afaa27a5a2a760b11b60448201526064015b60405180910390fd5b60008111801561009f575060648111155b80156100aa57508082145b6100e05760405162461bcd60e51b81526020600482015260076024820152662120a22fa622a760c91b6044820152606401610085565b6000805b828110156102a6576000878783818110610100576101006103e4565b905060200201602081019061011591906103fa565b9050600086868481811061012b5761012b6103e4565b60200291909101359150506001600160a01b0382161580159061014e5750600081115b6101855760405162461bcd60e51b81526020600482015260086024820152674241445f4954454d60c01b6044820152606401610085565b604080513360248201526001600160a01b038481166044830152606480830185905283518084039091018152608490920183526020820180516001600160e01b03166323b872dd60e01b17905291516000928392908e16916101e7919061041c565b6000604051808303816000865af19150503d8060008114610224576040519150601f19603f3d011682016040523d82523d6000602084013e610229565b606091505b5091509150818015610253575080511580610253575080806020019051810190610253919061044b565b61028b5760405162461bcd60e51b81526020600482015260096024820152681611915497d190525360ba1b6044820152606401610085565b610295838761046d565b9550846001019450505050506100e4565b50604080518381526020810183905233916001600160a01b038a16917fbd6ef725dab39d809b8261b5d1aebf4cdbbda52961181039f6e4629a1584735c910160405180910390a350505050505050565b80356001600160a01b038116811461030d57600080fd5b919050565b60008083601f84011261032457600080fd5b50813567ffffffffffffffff81111561033c57600080fd5b6020830191508360208260051b850101111561035757600080fd5b9250929050565b60008060008060006060868803121561037657600080fd5b61037f866102f6565b9450602086013567ffffffffffffffff81111561039b57600080fd5b6103a788828901610312565b909550935050604086013567ffffffffffffffff8111156103c757600080fd5b6103d388828901610312565b969995985093965092949392505050565b634e487b7160e01b600052603260045260246000fd5b60006020828403121561040c57600080fd5b610415826102f6565b9392505050565b6000825160005b8181101561043d5760208186018101518583015201610423565b506000920191825250919050565b60006020828403121561045d57600080fd5b8151801515811461041557600080fd5b8082018082111561048e57634e487b7160e01b600052601160045260246000fd5b9291505056fea2646970667358221220133ed4b1ea3fe3c9bda32b8718376083e70d3345beb3f85c816be554c41bc52864736f6c634300081a0033",
  deployedBytecode: "0x608060405234801561001057600080fd5b506004361061002b5760003560e01c80634885b25414610030575b600080fd5b61004361003e36600461035e565b610045565b005b826001600160a01b03861661008e5760405162461bcd60e51b815260206004820152600a6024820152692d22a927afaa27a5a2a760b11b60448201526064015b60405180910390fd5b60008111801561009f575060648111155b80156100aa57508082145b6100e05760405162461bcd60e51b81526020600482015260076024820152662120a22fa622a760c91b6044820152606401610085565b6000805b828110156102a6576000878783818110610100576101006103e4565b905060200201602081019061011591906103fa565b9050600086868481811061012b5761012b6103e4565b60200291909101359150506001600160a01b0382161580159061014e5750600081115b6101855760405162461bcd60e51b81526020600482015260086024820152674241445f4954454d60c01b6044820152606401610085565b604080513360248201526001600160a01b038481166044830152606480830185905283518084039091018152608490920183526020820180516001600160e01b03166323b872dd60e01b17905291516000928392908e16916101e7919061041c565b6000604051808303816000865af19150503d8060008114610224576040519150601f19603f3d011682016040523d82523d6000602084013e610229565b606091505b5091509150818015610253575080511580610253575080806020019051810190610253919061044b565b61028b5760405162461bcd60e51b81526020600482015260096024820152681611915497d190525360ba1b6044820152606401610085565b610295838761046d565b9550846001019450505050506100e4565b50604080518381526020810183905233916001600160a01b038a16917fbd6ef725dab39d809b8261b5d1aebf4cdbbda52961181039f6e4629a1584735c910160405180910390a350505050505050565b80356001600160a01b038116811461030d57600080fd5b919050565b60008083601f84011261032457600080fd5b50813567ffffffffffffffff81111561033c57600080fd5b6020830191508360208260051b850101111561035757600080fd5b9250929050565b60008060008060006060868803121561037657600080fd5b61037f866102f6565b9450602086013567ffffffffffffffff81111561039b57600080fd5b6103a788828901610312565b909550935050604086013567ffffffffffffffff8111156103c757600080fd5b6103d388828901610312565b969995985093965092949392505050565b634e487b7160e01b600052603260045260246000fd5b60006020828403121561040c57600080fd5b610415826102f6565b9392505050565b6000825160005b8181101561043d5760208186018101518583015201610423565b506000920191825250919050565b60006020828403121561045d57600080fd5b8151801515811461041557600080fd5b8082018082111561048e57634e487b7160e01b600052601160045260246000fd5b9291505056fea2646970667358221220133ed4b1ea3fe3c9bda32b8718376083e70d3345beb3f85c816be554c41bc52864736f6c634300081a0033"
};
