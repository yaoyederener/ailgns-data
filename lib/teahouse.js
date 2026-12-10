// 🍵 起源茶舍奖池计划 · 核心规则与可复算公平开奖算法
// 1. 参与一次 5 DAI（Anubis 链 DAI），每 5 DAI 记 1 张顺序奖券，资金全部进入公开奖池
// 2. 每日北京时间 22:00 准时开奖，只要有人参与即随机必中 1 名幸运茶友
// 3. 中奖者独享奖池 90% 资金（按实时价折算并发放 AiLGNS），余下 10% 默认滚存下期底池
// 4. 奖池来源全公开：自有资金注入 + 茶友 5 DAI 参与注入 + 外部利润回馈注入（+ 往期结转）

export const TEAHOUSE = {
  entryDai: 5,
  maxBatchTickets: 100,
  prizeBps: 9000,       // 90% 发给当期唯一中奖者（发 AiLGNS）
  retainBps: 1000,      // 10% 结转下期底池 / 运营留存
  drawHourBjt: 22,      // 每日北京时间 22:00 准时开奖
  seedAheadBlocks: 5,   // 封榜后取未来第 5 个 Anubis 区块哈希做随机种子（约 5.5 秒，防任何预测篡改）
  dai: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14",
  ailgns: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb",
  ailDaiPool: "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0"
};

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

// 按北京时间每日 22:00 切期：21:59:59 前归当日 22:00 期，22:00:00 起自动归次日 22:00 期
export function currentRoundId(nowMs = Date.now()) {
  const shifted = new Date(nowMs + 10 * 3600e3); // UTC+8 再加 2 小时 = UTC+10，刚好在 22:00 BJT 跨零点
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
  // 北京时间 22:00:00 = 同日 UTC 14:00:00
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 14, 0, 0);
}

export function summarizePool(round, ailPx) {
  const rolloverDai = round2(round && round.rolloverDai);
  let selfDai = 0, profitDai = 0, memberDai = 0, totalTickets = 0;
  for (const inj of (round && round.injections) || []) {
    const amt = Number(inj && inj.amt) || 0;
    if (inj && inj.src === "profit") profitDai += amt;
    else selfDai += amt;
  }
  const uniq = new Set();
  for (const en of (round && round.entries) || []) {
    memberDai += Number(en && en.dai) || 0;
    totalTickets += Number(en && en.tickets) || 0;
    if (en && en.a) uniq.add(String(en.a).toLowerCase());
  }
  selfDai = round2(selfDai);
  profitDai = round2(profitDai);
  memberDai = round2(memberDai);
  const totalDai = round2(rolloverDai + selfDai + memberDai + profitDai);
  const prizeDai = round2((totalDai * TEAHOUSE.prizeBps) / 10000);
  const retainDai = round2(totalDai - prizeDai);
  const px = Number(ailPx) > 0 ? Number(ailPx) : 0;
  const estAilgns = px > 0 ? round4(prizeDai / px) : 0;
  return {
    rolloverDai,
    selfDai,
    memberDai,
    profitDai,
    totalDai,
    prizeDai,
    retainDai,
    estAilgns,
    totalTickets,
    uniquePlayers: uniq.size
  };
}

// 可公开复算的公平开奖算法：SHA-256(seedHash + ":tea:" + roundId) % totalTickets + 1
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
  const winIdx = Number(BigInt("0x" + digest) % BigInt(n)); // 0 .. n-1
  return {
    input,
    digest,
    winTicket: winIdx + 1 // 1 .. n
  };
}

export function findEntryByTicket(entries, ticketNo) {
  const t = Math.floor(Number(ticketNo) || 0);
  if (t <= 0) return null;
  for (const en of entries || []) {
    if (t >= Number(en.startNo) && t <= Number(en.endNo)) return en;
  }
  return null;
}
