// 🎉 随机派对 · 核心规则、整数 Wei 账本计算与可复算公平开奖算法
// 1. 参与一次 5 DAI（Anubis 链 DAI，18 位精度，同时即链原生 Gas），每满 5 DAI 记 1 张顺序奖券，直入「参与者奖池专户」
// 2. 社区团队长/外部赞助资金直入「社区注入专户」，服务器单写者按最终确认区块自动扫链入池公示
// 3. 每日北京时间 22:00 截止，双专户扫描完全覆盖截止块后封榜，锁定最新链头未来第 10 块并待其 finalized 后取哈希 SHA-256 抽签
// 4. 全链路精确整数 wei 记账：90% 独享大奖自动兑换发放 AiLGNS，余下 10% 扣极少链上 Gas 预算（0.05 DAI/期）后滚存下期底池

export const TEAHOUSE = {
  entryDai: 5,
  entryWei: "5000000000000000000", // 5 * 10^18 wei
  uiMaxBatchTickets: 100,          // 前端快捷步进上限（链上每满 5 DAI 按整除记 1 张顺序奖券）
  prizeBps: 9000,                  // 90% 发给当期唯一中奖者（实发 AiLGNS）
  retainBps: 1000,                 // 10% 留存（扣 0.05 DAI 链上 Gas 预算后滚存下期底池）
  roundGasBudgetWei: "50000000000000000", // 0.05 DAI/期链上 Gas 预算（覆盖归集+授权+兑换+发奖）
  drawHourBjt: 22,                 // 每日北京时间 22:00 准时截止
  seedAheadBlocks: 10,             // 封榜时取最新链头 + 10 块并等待 finalized 后开奖
  dai: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14",
  ailgns: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb",
  ailDaiPool: "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0",
  daiDecimals: 18,
  ailgnsDecimals: 18
};

export const PARTY = TEAHOUSE;

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

export function toBigIntSafe(v) {
  try {
    if (typeof v === "bigint") return v >= 0n ? v : 0n;
    const s = String(v == null ? "0" : v).trim();
    if (/^0x[0-9a-fA-F]+$/.test(s)) return BigInt(s);
    if (/^\d+$/.test(s)) return BigInt(s);
    return 0n;
  } catch (e) {
    return 0n;
  }
}

export function weiToNum(wei, dp) {
  const w = toBigIntSafe(wei);
  const scale = dp === 4 ? 10000n : 100n;
  const scaled = (w * scale) / (10n ** 18n);
  return Number(scaled) / Number(scale);
}

// 按北京时间每日 22:00 切期：21:59:59 前归当日 22:00 期，22:00:00 起自动归次日 22:00 期
export function currentRoundId(nowMs = Date.now()) {
  const shifted = new Date(nowMs + 10 * 3600e3);
  return shifted.toISOString().slice(0, 10);
}

export function prevRoundIdOf(roundId) {
  const m = String(roundId || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 1);
  return new Date(t).toISOString().slice(0, 10);
}

export function drawAtMs(roundId) {
  const m = String(roundId || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 14, 0, 0);
}

export function summarizePool(round, ailPx) {
  const rolloverWei = toBigIntSafe(round && round.rolloverWei);
  let communityWei = 0n;
  let memberWei = 0n;
  let totalTickets = 0;

  for (const inj of (round && round.injections) || []) {
    communityWei += toBigIntSafe(inj && inj.amtWei);
  }
  const uniq = new Set();
  for (const en of (round && round.entries) || []) {
    memberWei += toBigIntSafe(en && en.amtWei);
    totalTickets += Number(en && en.tickets) || 0;
    if (en && en.a) uniq.add(String(en.a).toLowerCase());
  }

  const totalWei = rolloverWei + communityWei + memberWei;
  const prizeWei = (totalWei * BigInt(TEAHOUSE.prizeBps)) / 10000n;
  const retainWei = totalWei - prizeWei;
  const prizeDai = weiToNum(prizeWei, 2);
  const px = Number(ailPx) > 0 ? Number(ailPx) : 0;

  return {
    rolloverWei: rolloverWei.toString(),
    communityWei: communityWei.toString(),
    memberWei: memberWei.toString(),
    totalWei: totalWei.toString(),
    prizeWei: prizeWei.toString(),
    retainWei: retainWei.toString(),
    rolloverDai: weiToNum(rolloverWei, 2),
    communityDai: weiToNum(communityWei, 2),
    memberDai: weiToNum(memberWei, 2),
    totalDai: weiToNum(totalWei, 2),
    prizeDai,
    retainDai: weiToNum(retainWei, 2),
    estAilgns: px > 0 ? round4(prizeDai / px) : 0,
    totalTickets,
    uniquePlayers: uniq.size
  };
}

export async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  const arr = new Uint8Array(buf);
  let hex = "";
  for (let i = 0; i < arr.length; i++) hex += arr[i].toString(16).padStart(2, "0");
  return hex;
}

export async function pickWinningTicket(totalTickets, seedHash, roundId) {
  const n = Math.floor(Number(totalTickets) || 0);
  if (n <= 0) return null;
  const input = String(seedHash || "").toLowerCase() + ":tea:" + String(roundId || "");
  const digest = await sha256Hex(input);
  const winIdx = Number(BigInt("0x" + digest) % BigInt(n));
  return { input, digest, winTicket: winIdx + 1 };
}

export function findEntryByTicket(entries, ticketNo) {
  const t = Math.floor(Number(ticketNo) || 0);
  if (t <= 0) return null;
  for (const en of entries || []) {
    if (t >= Number(en.startNo) && t <= Number(en.endNo)) return en;
  }
  return null;
}
