// ⚡ 极速预言家：只读算账（站长 2026-11-12 定稿）。和机器人 monita/fast_oracle.py 是同一套规则，改一边必须改另一边。
//   一期 10 分钟，整点对齐；期号 = 区块时间戳 // 600；开奖 = 本期结束后第一个区块的哈希 % 10。
//   票 = 上线之后新注册的纯数字 .ailgns 域名，付多少 DAI 就是多少票，记在付款钱包上；续费不算。
//   下注 = 钱包给极速资金池转 0 个 DAI，交易数据末尾带「ailgns-fast:数字:票数」；超过剩余按剩余算。
//   每张下注的票带 0.9 DAI 进本期奖池，猜中的按票数平分；没人中整池滚到下一期。
//   发奖 = 机器人用极速资金池钱包转 AiLGNS，交易数据末尾带「ailgns-fast-pay:期号」；这里只读这条链上记录来显示「已发」。
// 这里不发任何交易、不碰任何私钥。
import { rpcFetch } from "./rpcfetch.js";
import { RPCS } from "./teamlib.js";

export const FAST_POOL = "0x8610bf581b1c10cb7d372f93b8cdcde382a7c1d1";
export const FAST_START = 18976231; // 上线区块（2026-11-12 开闸，和 monita/fast_oracle.py 同一个数）。填 null = 没开始（正式站不开放，preview 用最近 6 小时试算）
// 🆕 新规则（站长 2026-11-14 定稿，和 monita/fast_oracle.py 同一套；改一边必须改另一边）。V2_START = 新规则生效的区块，null = 还没开闸，一切照旧。
//   ① 票：任何新注册的 .ailgns 域名都行，但要「批量」——同一个钱包 600 个区块（约 10 分钟）内注册 2 个及以上，每个都算票。落单的一个不算票。
//   ② 返奖（站长同日改口）：猜中每张票发 1.9 DAI = 本金 1 + 净赚 0.9，不分别人的钱；没猜中一分不返。每张票只有 0.9 DAI 进极速池，猜中多拿的 1 DAI 从没猜中的票钱里出；
//      运营收入 = 下注的新票 × 0.9 − 猜中的新票 × 1.9（可能是负数）。池里的钱不够发时不打折，等钱够了再发。
//   ③ 老票（V2_START 之前买的纯数字域名）按旧规则用完：进老奖池，猜中的按票数分，没人中滚存。两种票都有时先用老票。
export const V2_START = 19100010; // 2026-11-14 约 13:47 北京时间开闸（站长「开闸，上限 100 张」），和 monita/fast_oracle.py 同一个数
const PAIR = 600;
// 🤖 代注册机器人钱包（names-batch.js 里的 REG）：它替客户注册，链上「付款的人」是它。老规则：它付款的不算票（页面一直这么写；2026-11-14 前程序算错过，已改对重算）。新规则：票记给域名主人
const REG_BOT = "0x21425f852a1e0fb798fb9ebeb288def27bc0f2d1";
/* 🏷 每日预言家入口的注册（站长 2026-11-25：「想玩每日预测就从每日预言家的界面注册，奖金分别进不同的奖池」）：
   从每日预言家页进来注册的，注册交易的数据最后带 8 个字节的记号 AILDAILY（names.js 加的，合约不看）。带记号的注册：不算极速预言家的票，注册费 95% 进每日预言家奖池
   ——和「神算子领奖期的注册」走同一条路（先从记票里拿掉，转钱机器人记进每日奖池那本账）。
   只认：直接发给域名合约的 register 交易、数据以记号结尾、区块 ≥ DAILY_TAG_GATE。0 = 还没开闸，一切照旧。和 monita/fast_oracle.py 的同名常量必须一样。 */
export const DAILY_TAG = "41494c4441494c59", DAILY_TAG_GATE = 20021679; // 2026-11-25 开闸（站长「上线」）
export const hasDailyTag = (tx) => !!tx && typeof tx.input === "string" && tx.input.slice(0, 10).toLowerCase() === "0xd868a84f" && tx.input.toLowerCase().endsWith(DAILY_TAG) && String(tx.to || "").toLowerCase() === NAMES_TAGGED;
const NAMES_TAGGED = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
export const STATE_V = 2; // 账本版本：记票口径变了就加 1，接口发现存的是旧版本会从上线区块重新数（和 monita/fast_oracle.py 的 STATE_V 同步改）
export const TREND_KEEP = 150; // 走势图最多留多少期的开奖数字（150 期 = 25 小时）
// CONFIRM：开奖区块之后再等几个块才算数。这条链 1 个块就最终确认（节点的 finalized 只比最新落后 1 块），
// 站长 2026-11-28「秒到账」：从 20 块（约 21 秒）改成 2 块，和发奖机器人（monita fast_oracle.py 的 safe_block）一致，页面开奖结果也跟着快
export const ROUND = 600, CONFIRM = 2, TRIAL_BLOCKS = 21600, PREFIX = "ailgns-fast:", PAY_PREFIX = "ailgns-fast-pay:";
const DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", AIL = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", NAMES = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
const PAID = "0x26c4308021cef5cdbc618fee8b61faf9de6b8f7e4e49fac43869dc1a26756408", REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const SOURCE = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 收款钱包：票款先到这里，机器人再把 90% 转进奖池钱包
const OWN = { "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6": 1, "0x89dd06754bb239b6c4c92bc47c8fa72889084e27": 1 }; // 站长自己付的不算票
export const FLOW_START = 19105450; // 💰 奖池跟着买票涨（站长 2026-11-14）：这个区块起每笔票款都转 90% 进奖池（和 monita/fast_oracle.py 的 FLOW_START 同数）。网站按它算「在路上的票款」
export const CAP2 = 100; // 单注上限（站长 2026-11-14 定）：每个钱包每期最多押 100 张新票，超出的不算下注、票留在钱包里（和 monita/fast_oracle.py 的 CAP2 同一个数）
const POT = 9n * 10n ** 17n, WEI = 10n ** 18n, WIN2 = 19n * 10n ** 17n; // 每张票 0.9 DAI 进池；新票猜中每张发 1.9 DAI
/* 🆕🆕 赔率更正（站长 2026-11-17 深夜，和 monita/fast_oracle.py 同一套，改一边必须改另一边）：
   「我当初的设计是全包要 20 DAI、只给 19 DAI」= 十个数字全包返 95%、平台留 5% → 猜中每张应该发 9.5 DAI（1.9 是我当时理解错了）。
   从第 V3_ROUND 期起（期号 = 时间戳 / ROUND；null = 还没开闸，照旧）：猜中每张 9.5；记账时每张票 1 DAI 全进池；每个钱包每期上限 100 → 20 张。
   后两条站长只点了「确认 9.5」没明说，我按建议先这么写，开闸前要他点头 */
export const V3_ROUND = 2991554; // 2026-11-18 00:20（北京）开闸（站长：「池子里有多少算多少，投注上限，后期再补」），和 monita/fast_oracle.py 同一个数
const WIN3 = 95n * 10n ** 17n, POT3 = WEI, CAP3 = 20;
const v3 = (rid) => !!V3_ROUND && Number(rid) >= V3_ROUND;
/* 🆕🆕🆕 老票按老赔率（站长 2026-11-18 凌晨选的方案 A；和 monita/fast_oracle.py 同一套，改一边必须改另一边）：
   9.5 开闸时客户手里还有 3,738 张按「猜中 1.9」买的票，全按 9.5 兑池子不够。站长本想作废，改成：老票不作废，按买的时候的 1.9 兑；只有新买的票按 9.5。
   NEW_BLOCK = 发票区块 ≥ 它的票是「新票」（bal3）：猜中每张 9.5、1 DAI 全进池、每钱包每期上限 20 张。
   V4_ROUND  = 从这一期起，NEW_BLOCK 之前的票（bal2）改回 1.9 / 0.9 进池 / 每期上限 100 张。两个数都是 null = 还没开闸，照旧。
   一笔下注先用最老的纯数字票（bal），再用新票（bal3），最后才用 1.9 的老票（bal2）。一期里的下注记成 [钱包, 数字, 最老的票, 交易, 1.9 的票, 9.5 的票] */
export const NEW_BLOCK = 19375289, V4_ROUND = 2991558; // 2026-11-18 凌晨开闸，和 monita/fast_oracle.py 同一个数
const WINN = WIN3, POTN = POT3, CAPN = CAP3;
const v4 = (rid) => !!V4_ROUND && Number(rid) >= V4_ROUND;
/* 🗑 老票作废（站长 2026-11-27：「规则一律按新的来，老票不要了，简化规则，让人一目了然」；和 monita/fast_oracle.py 同一套，改一边必须改另一边）：
   从第 OLD_VOID_ROUND 期起，下注只用新票（bal3：猜中每张 9.5、每钱包每期最多 20 张）；最老的纯数字票（bal）和 1.9 的票（bal2）清零作废，记在 st.oldVoid。
   作废之前已经押进去、还没开奖的老票照旧开奖、照旧发。null = 还没开闸，一切照旧。
   定的时候全站没用的老票：最老的 120 张 + 1.9 的 1,828 张（新票 1,300 张不受影响）。 */
export const OLD_VOID_ROUND = 2992950; // 2026-11-27 17:00（北京）这一期起，和 monita/fast_oracle.py 同一个数
const oldVoid = (rid) => !!OLD_VOID_ROUND && Number(rid) >= OLD_VOID_ROUND;
/* 🛡 每个数字每期总限额（站长 2026-11-30：「在不掏空底池的情况下，对客户进行限制下注上限？动态调整？」→「按 20% 做」；和 monita/fast_oracle.py 同一套，改一边必须改另一边）：
   以前只限「每个钱包每期 20 张」，没限总量：十来个钱包同一期押中同一个数字，一期就能把池子赔光。
   从第 CAPD_ROUND 期起（null = 还没开闸，一切照旧）：每一期、每个数字，所有钱包加起来最多押 capd 张 9.5 的新票，
     capd = 极速池钱包在「这一期开始前最后一个区块」的 DAI 余额（eth_getBalance，原生币）× CAPD_BP / 10000 ÷ 9.5，向下取整。
   → 一期最多赔掉池子的 CAPD_BP（20%）；池子涨限额跟着涨，跌了跟着收。先到先得（按区块、序号）：超出的不算下注，票留在钱包里
   （和每钱包 20 张的上限同一个处理）；每钱包每期 20 张照旧。
   余额读的是那个区块的历史余额，网站和机器人读到同一个数；读不到就这一轮先不记账，下一轮再来（宁可晚记，不能两边不一样）。
   算出来的限额记在 st.capd[期号]，一期只读一次。 */
export const CAPD_ROUND = 2993368, CAPD_BP = 2000; // 2026-11-30 14:40（北京）这一期起（站长「开闸」），和 monita/fast_oracle.py 同一个数
export const capdOn = (rid) => !!CAPD_ROUND && Number(rid) >= CAPD_ROUND;
export const capdOf = (balWei) => Number(BigInt(balWei) * BigInt(CAPD_BP) / 10000n / WINN);
const tally = (o) => Object.values(o || {}).reduce((t, x) => t + x, 0);
export function voidOld(st, rid) { // 到了作废那一期：老票清零（只做一次）。返回 true = 这次清了
  if (!oldVoid(rid) || st.oldVoid) return false;
  st.oldVoid = { r: OLD_VOID_ROUND, n1: tally(st.bal), n2: tally(st.bal2) };
  st.bal = {}; st.bal2 = {};
  return true;
}
export const win2Of = (rid) => (v4(rid) ? WIN2 : v3(rid) ? WIN3 : WIN2), pot2Of = (rid) => (v4(rid) ? POT : v3(rid) ? POT3 : POT), cap2Of = (rid) => (v4(rid) ? CAP2 : v3(rid) ? CAP3 : CAP2);
/* 🏆 神算子领奖用的名字不算极速票（站长 2026-11-22 晚：「神算子批量销毁的域名奖池进入每日大奖，不进入极速预言」；和 monita/fast_oracle.py 同一套，改一边必须改另一边）
   中了神算子大奖的钱包，领奖期里（中奖 2 分钟后 → 领奖截止，一共 3 天）注册的 .ailgns 名字都不算极速票（机器人代注册的按域名主人认），也不和别的注册「凑一对」；
   这些注册费的 95% 由 monita/oracle_prize.py 转进每日大奖奖池，不进极速奖池。
   名单 CLAIMS = [{a, f, t}]（f / t 是毫秒）：functions/api/fast.js 从中奖名单 or:pay 算出来、记进 fast:jpc（只加不改），机器人从 /api/fast?jpc=1 读同一份。
   JP_GATE = 开闸区块：这个区块之前的注册一律照旧（网站和机器人两本账从同一个区块起换规则）；null = 还没开闸，一切照旧。
   「中奖 2 分钟后」：中奖名单写进 KV 要几十秒才到处都读得到，留 2 分钟，免得两边一边读到、一边没读到。 */
export const JP_GATE = 19802043; // 2026-11-22 深夜开闸（站长「上线」），和 monita/fast_oracle.py 同一个数
export const JP_SKIP_FROM = "2026-11-22", JP_LAG = 120e3;
let CLAIMS = [];
export function setClaims(list) { CLAIMS = (list || []).map((c) => ({ a: String(c.a).toLowerCase(), f: Number(c.f), t: Number(c.t) })); }
export const inClaim = (a, ms) => CLAIMS.some((c) => c.a === a && c.f <= ms && ms <= c.t);
const hex = (n) => "0x" + n.toString(16), pad = (a) => "0x" + a.replace(/^0x/, "").toLowerCase().padStart(64, "0");

export async function batch(calls) {
  const out = [];
  for (let i = 0; i < calls.length; i += 40) {
    const part = calls.slice(i, i + 40);
    let err, got = null;
    for (let k = 0; k < RPCS.length * 2 && !got; k++) {
      try {
        const r = await rpcFetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(part.map((c, j) => ({ jsonrpc: "2.0", id: j, method: c[0], params: c[1] }))) });
        const j = await r.json();
        if (!Array.isArray(j) || j.length !== part.length) throw new Error("rpc");
        const res = new Array(part.length);
        for (const x of j) { if (x.error) throw new Error(x.error.message || "rpc"); res[x.id] = x.result; }
        got = res;
      } catch (e) { err = e; }
    }
    if (!got) throw err;
    out.push(...got);
  }
  return out;
}

function labelOf(data) {
  try {
    const h = data.slice(2), off = parseInt(h.slice(0, 64), 16) / 32, ln = parseInt(h.slice(off * 64, off * 64 + 64), 16);
    const b = new Uint8Array((h.slice((off + 1) * 64, (off + 1) * 64 + ln * 2).match(/../g) || []).map((x) => parseInt(x, 16)));
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch (e) { return ""; }
}
function memoOf(input, prefix) { // transfer(…) 后面附的字：以 prefix 开头就返回后面那段，否则 null
  if (!input || input.slice(0, 10) !== "0xa9059cbb" || input.length <= 138) return null;
  try {
    const b = new Uint8Array((input.slice(138).match(/../g) || []).map((x) => parseInt(x, 16)));
    const s = new TextDecoder("utf-8", { fatal: true }).decode(b);
    return s.indexOf(prefix) === 0 ? s.slice(prefix.length) : null;
  } catch (e) { return null; }
}
export const MULTI_START = 19103400; // 一笔下注押多个数字，从这个区块起才认（约 2026-11-14 14:44 北京时间；和 monita/fast_oracle.py 的 MULTI_START 同一个数）
// transfer(极速池, 0) 后面附的字 → [[数字, 每个数字几张], …]。老写法「7:3」；新写法「0123:1」= 0、1、2、3 各 1 张（MULTI_START 之后才认，数字不能重复）。不合规 → []
export function betOf(memo, blk) {
  const m = /^([0-9]{1,10}):([1-9][0-9]{0,8})$/.exec(memo || "");
  if (!m) return [];
  const ds = m[1];
  if (ds.length > 1 && (blk < MULTI_START || new Set(ds).size !== ds.length)) return [];
  return ds.split("").map((c) => [Number(c), Number(m[2])]);
}
export function decodeBet(input, blk) { return betOf(memoOf(input, PREFIX), blk); }
const lkey = (l) => [parseInt(l.blockNumber, 16), parseInt(l.logIndex, 16)];
// 从域名合约的一批日志里挑出【新注册】（同一笔交易里 Paid 后面跟着 NameRegistered；续费只有 Paid，不算；站长自己付的不算）
function allRegs(logs) {
  const ls = logs.slice().sort((x, y) => lkey(x)[0] - lkey(y)[0] || lkey(x)[1] - lkey(y)[1]), out = [], paid = {};
  for (const l of ls) {
    const tx = l.transactionHash;
    if (l.topics[0] === PAID) { paid[tx] = ["0x" + l.topics[1].slice(26).toLowerCase(), BigInt("0x" + l.data.slice(66, 130)), lkey(l)[1]]; continue; }
    if (l.topics[0] !== REG) continue;
    const p = paid[tx]; delete paid[tx];
    const lab = labelOf(l.data);
    if (!p || OWN[p[0]]) continue;
    out.push({ b: lkey(l)[0], i: lkey(l)[1], w: p[0], cost: p[1], lab, tx, pi: p[2], owner: l.topics.length > 2 ? "0x" + l.topics[2].slice(26).toLowerCase() : p[0] });
  }
  return out;
}
// 新规则：一批注册里哪些算票、什么时候发票。regs = [{b, i, w}]（只传新规则生效以后的）。返回 {"区块:序号": [发票区块, 发票序号, 先后]}，不在里面 = 落单
//   同一个钱包：前一个注册在 600 个区块以内 → 自己注册那一刻发票；前面没有、但后一个在 600 以内（一批里的第一个）→ 等第二个出现时一起发，排在它前面
export function pairGrants(regs) {
  const by = {}, out = {};
  for (const r of regs.slice().sort((x, y) => x.b - y.b || x.i - y.i)) (by[r.w] = by[r.w] || []).push(r);
  for (const L of Object.values(by)) L.forEach((r, k) => {
    if (k > 0 && r.b - L[k - 1].b <= PAIR) out[r.b + ":" + r.i] = [r.b, r.i, 1];
    else if (k + 1 < L.length && L[k + 1].b - r.b <= PAIR) out[r.b + ":" + r.i] = [L[k + 1].b, L[k + 1].i, 0];
  });
  return out;
}
// 哪些新注册算票 → [{gb, gi, gs（发票位置）, b（注册区块）, w, cost, lab, tx, pi, ver 1/2}]。新规则那部分要看前后 600 个区块：传进来的日志要比要的范围往前多带 1200 个区块
// skip = Set("区块:序号")：神算子领奖用的注册（claimKeys 算出来的），先拿掉再数票
export function ticketRegs(logs, v2, nb, skip) {
  const start = v2 === undefined ? V2_START : v2, newBlk = nb === undefined ? NEW_BLOCK : nb, regs = allRegs(logs).filter((r) => !skip || !skip.has(r.b + ":" + r.i)), out = [];
  const who = (r) => (r.w === REG_BOT ? r.owner : r.w); // 票记给谁：机器人代点的记给域名主人，自己点的记给付款钱包
  const g = pairGrants(regs.filter((r) => start && r.b >= start).map((r) => ({ b: r.b, i: r.i, w: who(r) })));
  for (const r of regs) {
    if (start && r.b >= start) { const at = g[r.b + ":" + r.i]; if (at) out.push({ ...r, w: who(r), gb: at[0], gi: at[1], gs: at[2], ver: newBlk && at[0] >= newBlk ? 3 : 2 }); }
    else if (/^[0-9]+$/.test(r.lab) && r.w !== REG_BOT) out.push({ ...r, gb: r.b, gi: r.i, gs: 1, ver: 1 }); // 老规则：机器人代点的不算票
  }
  return out;
}
// 给日报 / 每日奖池用：这批日志里哪些 Paid 是极速预言家的票款（上线后新注册的纯数字 .ailgns）→ Set("交易:日志序号")。
// 这部分收入 90% 进极速池，不进每日奖池，所以每日奖池算「域名收入 × 70%」时要先减掉它。没上线时永远是空的。
export const FAST_REG_TOPIC = REG;
export function fastPaid(logs) {
  const out = new Set();
  if (!FAST_START) return out;
  // 注意：日报是一段一段扫的，这里只在这一段日志里找同伴；一批注册正好跨在两段的边上会少算，只影响页面上「当天进账」的显示，不影响机器人实际分钱（机器人前后都多看）
  for (const r of ticketRegs(logs.filter((l) => String(l.address).toLowerCase() === NAMES))) if (r.b >= FAST_START) out.add(r.tx + ":" + r.pi);
  return out;
}

// 这批日志里哪些注册是「神算子领奖用的」→ Set("区块:序号")。tsOf(区块) = 这个区块的时间（秒）。gate 不传就用 JP_GATE（测试时传）
export function claimCands(logs, gate) {
  const g = gate === undefined ? JP_GATE : gate;
  if (!g || !CLAIMS.length) return [];
  return allRegs(logs).map((r) => ({ b: r.b, i: r.i, w: r.w === REG_BOT ? r.owner : r.w })).filter((r) => r.b >= g && CLAIMS.some((c) => c.a === r.w));
}
export function claimKeys(logs, tsOf, gate) {
  const out = new Set();
  for (const r of claimCands(logs, gate)) if (inClaim(r.w, tsOf(r.b) * 1000)) out.add(r.b + ":" + r.i);
  return out;
}
// 读一段区块里的新票和新下注
async function scan(a, b, blocks) {
  const calls = [], kinds = [];
  const lo = V2_START ? Math.max(FAST_START || a, a - 2 * PAIR) : a; // 新规则要往前多看 1200 个区块，才知道一个注册前面有没有同伴
  for (let s = lo; s <= b; s += 5000) { calls.push(["eth_getLogs", [{ address: NAMES, fromBlock: hex(s), toBlock: hex(Math.min(b, s + 4999)), topics: [[PAID, REG]] }]]); kinds.push(0); }
  for (let s = a; s <= b; s += 5000) {
    const e = Math.min(b, s + 4999);
    calls.push(["eth_getLogs", [{ address: DAI, fromBlock: hex(s), toBlock: hex(e), topics: [TRANSFER, null, pad(FAST_POOL)] }]]); kinds.push(1);
    calls.push(["eth_getLogs", [{ address: AIL, fromBlock: hex(s), toBlock: hex(e), topics: [TRANSFER, pad(FAST_POOL)] }]]); kinds.push(2);
  }
  const res = await batch(calls), nameLogs = [], betLogs = [], payLogs = [];
  res.forEach((ls, i) => [nameLogs, betLogs, payLogs][kinds[i]].push(...(ls || [])));
  const key = lkey;
  const tickets = [];
  const cands = claimCands(nameLogs); // 神算子领奖期里注册的：不算票
  if (cands.length) { await loadBlocks([...new Set(cands.map((r) => r.b))], blocks); if (cands.some((r) => !blocks[r.b])) throw new Error("block"); }
  let skip = cands.length ? claimKeys(nameLogs, (n) => blocks[n].t) : null;
  if (DAILY_TAG_GATE) { // 带「每日预言家入口」记号的注册：也从记票里拿掉。读不到交易就整段重来（宁可晚，不能记错票）
    const tr = allRegs(nameLogs).filter((r) => r.b >= DAILY_TAG_GATE);
    if (tr.length) {
      const hs = [...new Set(tr.map((r) => r.tx))], tt = await batch(hs.map((h) => ["eth_getTransactionByHash", [h]])), tagged = new Set();
      tt.forEach((t, k) => { if (!t) throw new Error("tx"); if (hasDailyTag(t)) tagged.add(hs[k]); });
      if (tagged.size) { skip = skip || new Set(); for (const r of tr) if (tagged.has(r.tx)) skip.add(r.b + ":" + r.i); }
    }
  }
  for (const r of ticketRegs(nameLogs, undefined, undefined, skip)) { const n = Number(r.cost / WEI); if (n > 0 && r.gb >= a && r.gb <= b) tickets.push({ b: r.gb, i: r.gi, s: r.gs, w: r.w, n, lab: r.lab, ver: r.ver, rb: r.b }); } // rb = 注册（付款）的区块，算「在路上的票款」用
  const zero = betLogs.filter((l) => BigInt(l.data) === 0n);
  // 收款钱包 → 奖池钱包的 DAI 转账（机器人把票款的 90% 转进来）：算「在路上的票款」用
  const moved = betLogs.filter((l) => BigInt(l.data) > 0n && String(l.topics[1] || "").toLowerCase() === pad(SOURCE)).map((l) => ({ b: lkey(l)[0], v: BigInt(l.data) }));
  const txs = await batch(zero.concat(payLogs).map((l) => ["eth_getTransactionByHash", [l.transactionHash]]));
  // 已经发出去的奖：极速池钱包自己直接发、并且带「ailgns-fast-pay:期号」的 AiLGNS 转账
  const paid = [];
  payLogs.forEach((l, i) => {
    const tx = txs[zero.length + i];
    if (!tx || String(tx.to || "").toLowerCase() !== AIL || String(tx.from).toLowerCase() !== FAST_POOL) return;
    const rid = memoOf(tx.input, PAY_PREFIX);
    if (rid && /^[0-9]+$/.test(rid)) paid.push({ r: Number(rid), w: "0x" + l.topics[2].slice(26).toLowerCase(), ail: String(BigInt(l.data)), tx: l.transactionHash });
  });
  const bets = [];
  zero.forEach((l, i) => {
    const tx = txs[i], frm = "0x" + l.topics[1].slice(26).toLowerCase();
    if (!tx || String(tx.to || "").toLowerCase() !== DAI || String(tx.from).toLowerCase() !== frm) return; // 必须是钱包自己直接发的
    decodeBet(tx.input, key(l)[0]).forEach((d, k) => bets.push({ b: key(l)[0], i: key(l)[1], w: frm, d: d[0], n: d[1], tx: l.transactionHash, k })); // k = 这笔里的第几个数字（排序用）
  });
  await loadBlocks([...new Set(bets.map((x) => x.b))], blocks);
  return { tickets, bets, paid, moved };
}

async function loadBlocks(ns, blocks) {
  const need = ns.filter((n) => n > 0 && !(n in blocks));
  const res = await batch(need.map((n) => ["eth_getBlockByNumber", [hex(n), false]]));
  need.forEach((n, i) => { blocks[n] = res[i] ? { t: parseInt(res[i].timestamp, 16), h: res[i].hash } : null; });
}
// 时间戳 >= ts 的第一个区块号；还没出返回 0。链大约 1 秒 1 块：先估，再一次读 9 个块左右挪
async function firstBlockAt(ts, latest, blocks) {
  if (latest.t < ts) return 0;
  const clamp = (n) => Math.max(5, Math.min(latest.n, n));
  let n = clamp(latest.n - (latest.t - ts));
  for (let k = 0; k < 8; k++) {
    const lo = Math.max(1, n - 4), hi = Math.min(latest.n, n + 4), ns = [];
    for (let x = lo; x <= hi; x++) ns.push(x);
    await loadBlocks(ns, blocks);
    if (ns.some((x) => !blocks[x])) break;
    for (let x = lo + 1; x <= hi; x++) if (blocks[x].t >= ts && blocks[x - 1].t < ts) return x;
    n = clamp(blocks[lo].t >= ts ? lo - Math.max(4, blocks[lo].t - ts) : hi + Math.max(4, ts - blocks[hi].t));
  }
  let lo = 1, hi = latest.n; // 兜底：二分
  while (lo < hi) { const m = (lo + hi) >> 1; await loadBlocks([m], blocks); if (blocks[m] && blocks[m].t >= ts) hi = m; else lo = m + 1; }
  await loadBlocks([lo], blocks);
  return lo;
}

export const fresh = (from) => ({ v: STATE_V, from, to: from - 1, saved: 0, bal: {}, sold: 0, names: 0, carry: "0", rounds: {}, done: [], draws: {}, void: 0 });

// 记账（纯计算，不读链）：按（区块, 序号, 先后）把新票、新下注记进账本。tsOf(区块) = 那个区块的时间戳
//   bal = 老票，bal2 = 新票；下注先用老票，不够再用新票；一期里的下注记成 [钱包, 数字, 老票数, 交易, 新票数]
export function book(st, tickets, bets, tsOf) {
  const ev = tickets.map((x) => ({ ...x, k: "T", s: x.s === undefined ? 1 : x.s })).concat(bets.map((x) => ({ ...x, k: "B", s: 2 }))).sort((x, y) => x.b - y.b || x.i - y.i || x.s - y.s || (x.k || 0) - (y.k || 0));
  for (const e of ev) {
    if (e.k === "T") {
      const key = e.ver === 3 ? "bal3" : e.ver === 2 ? "bal2" : "bal"; st[key] = st[key] || {};
      st[key][e.w] = (st[key][e.w] || 0) + e.n; st.sold += e.n; st.names += 1;
      if (e.ver >= 2) st.sold2 = (st.sold2 || 0) + e.n;
      if (e.ver >= 2 && e.rb >= FLOW_START) st.flowIn = (st.flowIn || 0) + e.n; // FLOW_START 之后付款的票：它的 90% 要进奖池
      continue;
    }
    voidOld(st, Math.floor(tsOf(e.b) / ROUND)); // 🗑 作废那一期起的下注：先把老票清零，下面就只会用到新票
    st.bal2 = st.bal2 || {};
    const rid = Math.floor(tsOf(e.b) / ROUND);
    const used2 = (st.rounds[rid] || []).reduce((t, x) => t + (x[0] === e.w ? (x[4] || 0) : 0), 0); // 这个钱包这一期已经押了多少新票
    st.bal3 = st.bal3 || {};
    const used3 = (st.rounds[rid] || []).reduce((t, x) => t + (x[0] === e.w ? (x[5] || 0) : 0), 0); // 这个钱包这一期已经押了多少 9.5 的新票
    const lim = capdOn(rid) ? (st.capd || {})[rid] : undefined; // 🛡 这一期每个数字的总限额（advance 记账前已经读好；没开闸 = 不限）
    if (capdOn(rid) && lim === undefined) throw new Error("第 " + rid + " 期的限额还没读到，这一轮先不记账");
    const usedD = lim === undefined ? 0 : (st.rounds[rid] || []).reduce((t, x) => t + (x[1] === e.d ? (x[5] || 0) : 0), 0); // 这个数字这一期所有人已经押了多少 9.5 的新票
    const n1 = Math.min(e.n, st.bal[e.w] || 0), n3 = Math.max(0, Math.min(e.n - n1, st.bal3[e.w] || 0, CAPN - used3, lim === undefined ? Infinity : lim - usedD)), n2 = Math.max(0, Math.min(e.n - n1 - n3, st.bal2[e.w] || 0, cap2Of(rid) - used2));
    if (n1 + n2 + n3 <= 0) { st.void += 1; continue; }
    if (n3) { st.bal3[e.w] -= n3; if (!st.bal3[e.w]) delete st.bal3[e.w]; }
    if (n1) { st.bal[e.w] -= n1; if (!st.bal[e.w]) delete st.bal[e.w]; }
    if (n2) { st.bal2[e.w] -= n2; if (!st.bal2[e.w]) delete st.bal2[e.w]; }
    (st.rounds[rid] = st.rounds[rid] || []).push(n3 ? [e.w, e.d, n1, e.tx, n2, n3] : n2 ? [e.w, e.d, n1, e.tx, n2] : [e.w, e.d, n1, e.tx]);
  }
  return ev.length;
}
// 结算一期（纯计算）：老票进老奖池按票数分、没人中滚存；新票猜中每张发 1.9 DAI；ops（运营收入）= 这一期下注的新票 × 0.9 − 猜中的新票 × 1.9，可能是负数
/* 站长 2026-11-17：「最近开奖」每格显示开奖区块哈希换算成数字的末 6 位，最后一位高亮，让大家看懂猜的是什么。
   tailOf = 哈希 % 1000000，补够 6 位；它的最后一位就是开奖数字（哈希 % 10）。st.dx[期号] = [末 6 位, 区块号]，只是给页面看的，不参与结算 */
export const tailOf = (h) => (BigInt(h) % 1000000n).toString().padStart(6, "0");
// 📒 累计发奖（站长 2026-11-19：后台要看总账——收了多少票款、发了多少奖）。只是给人看的数，不参与任何算钱，机器人那边不用跟着改。
// 账本只留最近 60 期的明细，所以另记一个累计数：PAID_BASE.r 这一期之前的，用机器人账本（monita data/fast_oracle.json 的发奖记录）加出来的数；
// 从这一期起，每结算一期就把这期该发的奖加进去。账本要是从头重数，也只加这一期以后的，不会重复算
export const PAID_BASE = { r: 2991836, wei: "2368100000000000000000" };
const roundPay = (pay) => Object.values(pay || {}).reduce((t, v) => t + BigInt(v), 0n);
const paidInit = (st) => { let s = BigInt(PAID_BASE.wei); for (const x of st.done || []) if (x.r >= PAID_BASE.r) s += roundPay(x.pay); return String(s); };
function paidAdd(st, rid, pay) {
  if (st.paidAll == null) st.paidAll = paidInit(st);
  if (rid >= PAID_BASE.r) st.paidAll = String(BigInt(st.paidAll) + roundPay(pay));
}
const keepTail = (st, rid, h, n) => { const t = tailOf(h); if (Number(t[5]) === st.draws[rid]) (st.dx = st.dx || {})[rid] = [t, n]; };
export function settleOne(st, rid, digit, n) {
  const bets = st.rounds[rid] || [];
  const tk = bets.reduce((t, x) => t + x[2], 0), pot = BigInt(st.carry) + BigInt(tk) * POT, win = {}, win2 = {};
  let lose2 = 0, tk2 = 0, tk3 = 0; const win3 = {};
  for (const x of bets) {
    const n2 = x[4] || 0, n3 = x[5] || 0; tk2 += n2; tk3 += n3;
    if (x[1] === digit && n3) win3[x[0]] = (win3[x[0]] || 0) + n3;
    if (x[1] === digit) { if (x[2]) win[x[0]] = (win[x[0]] || 0) + x[2]; if (n2) win2[x[0]] = (win2[x[0]] || 0) + n2; }
    else lose2 += n2;
  }
  const tot = Object.values(win).reduce((t, x) => t + x, 0), w2 = Object.values(win2).reduce((t, x) => t + x, 0), pay = {};
  let out = 0n;
  for (const w of Object.keys(win)) { const v = pot * BigInt(win[w]) / BigInt(tot); pay[w] = v; out += v; }
  st.carry = String(pot - out); // 老奖池：没人中整池滚存；有人中只剩分不尽的零头
  for (const w of Object.keys(win2)) pay[w] = (pay[w] || 0n) + BigInt(win2[w]) * win2Of(rid);
  const w3 = Object.values(win3).reduce((t, x) => t + x, 0);
  for (const w of Object.keys(win3)) pay[w] = (pay[w] || 0n) + BigInt(win3[w]) * WINN;
  for (const w of Object.keys(pay)) pay[w] = String(pay[w]);
  const ops = BigInt(tk2) * pot2Of(rid) - BigInt(w2) * win2Of(rid) + BigInt(tk3) * POTN - BigInt(w3) * WINN;
  if (ops !== 0n) st.ops = String(BigInt(st.ops || "0") + ops);
  paidAdd(st, rid, pay);
  st.done.push({ r: rid, d: digit, b: n, tk, pot: String(pot), win: tot, pay, bets, tk2, win2: w2, ops: String(ops), tk3, win3: w3 });
  delete st.rounds[rid]; st.draws[rid] = digit;
  // 老票全用完了、老奖池里还剩滚存：已经没有人能再赢它，归运营收入（只在新规则生效后；和机器人同一条）
  if (V2_START && BigInt(st.carry) > 0n && !Object.keys(st.bal).length && !Object.values(st.rounds).some((b) => b.some((x) => x[2] > 0))) { st.ops = String(BigInt(st.ops || "0") + BigInt(st.carry)); st.carry = "0"; }
}

// 🛡 读好第 rid 期每个数字的总限额（见 CAPD_ROUND）：这一期开始前最后一个区块的池子余额 → 张数。读不到会抛错（调用方这一轮不记账）。返回 true = 这次新读到的
async function needCapd(st, rid, latest, blocks) {
  st.capd = st.capd || {};
  if (st.capd[rid] !== undefined) return false;
  const n = await firstBlockAt(rid * ROUND, latest, blocks);
  if (!n) return false; // 这一期还没开始
  const [bal] = await batch([["eth_getBalance", [FAST_POOL, hex(n - 1)]]]);
  if (typeof bal !== "string" || !/^0x[0-9a-f]+$/i.test(bal)) throw new Error("读不到极速池在区块 " + (n - 1) + " 的余额");
  st.capd[rid] = capdOf(bal);
  for (const k of Object.keys(st.capd)) if (Number(k) < rid - 600) delete st.capd[k];
  return true;
}
// 往前推进一次：读新票 / 新下注 → 记账 → 能结算的期结算 → 补最近几期的开奖数字。返回 true = 有新东西（值得存档）
export async function advance(st, latest) {
  const blocks = {}; blocks[latest.n] = { t: latest.t, h: latest.h };
  let dirty = false;
  const head = Math.min(latest.n - 1, st.to + 50000); // 落后太多就分几次追
  if (head > st.to) {
    const { tickets, bets, paid, moved } = await scan(st.to + 1, head, blocks);
    if (CAPD_ROUND) for (const r of [...new Set(bets.map((x) => Math.floor(blocks[x.b].t / ROUND)))].sort((p, q) => p - q)) if (capdOn(r)) await needCapd(st, r, latest, blocks); // 🛡 先把这批下注涉及的期的限额读好（读不到就在动账本之前停下）
    for (const m of moved || []) if (m.b >= FLOW_START) { st.flowMoved = String(BigInt(st.flowMoved || "0") + m.v); dirty = true; }
    st.paid = st.paid || {};
    for (const x of paid) { st.paid[x.r + ":" + x.w] = [x.ail, x.tx]; dirty = true; }
    const n = book(st, tickets, bets, (b) => blocks[b].t);
    st.to = head; dirty = dirty || n > 0;
  }
  if (voidOld(st, Math.floor(latest.t / ROUND))) dirty = true; // 🗑 到点了、这期还没人下注：也把老票清掉（页面马上不再显示老票）
  // 结算：按期号从小到大，开奖区块出了、又过了 CONFIRM 个块、并且那之前的下注都读完了才结
  for (const rid of Object.keys(st.rounds).map(Number).sort((a, b) => a - b)) {
    const n = await firstBlockAt((rid + 1) * ROUND, latest, blocks);
    if (!n || latest.n - n < CONFIRM || st.to < n) break;
    settleOne(st, rid, Number(BigInt(blocks[n].h) % 10n), n);
    keepTail(st, rid, blocks[n].h, n);
    if (st.done.length > 60) { st.done = st.done.slice(-60); const old = st.done[0].r; for (const k of Object.keys(st.paid || {})) if (Number(k.split(":")[0]) < old) delete st.paid[k]; }
    dirty = true;
  }
  // 最近 8 期的开奖数字（没人下注的期也显示）；等 3 个块再认
  const cur = Math.floor(latest.t / ROUND);
  if (capdOn(cur)) { try { if (await needCapd(st, cur, latest, blocks)) dirty = true; } catch (e) { /* 🛡 正在进行的这一期的限额只是给页面看的：这次读不到下次再读，不耽误别的 */ } }
  for (let rid = cur - 8; rid < cur; rid++) {
    if (rid in st.draws && st.dx && st.dx[rid]) continue; /* 数字有了但还没记末 6 位的（上线前开的那几期）：补记一次 */
    const n = await firstBlockAt((rid + 1) * ROUND, latest, blocks);
    if (n && latest.n - n >= 3) { if (!(rid in st.draws)) st.draws[rid] = Number(BigInt(blocks[n].h) % 10n); keepTail(st, rid, blocks[n].h, n); dirty = true; }
  }
  // 🆕 2026-11-20 走势图（站长要彩票那种走势图）：开奖数字从留 40 期改成留 TREND_KEEP 期（只是显示用的记录，和算账无关；末 6 位哈希只有「最近开奖」那 8 格用，照旧留 40 期）
  for (const k of Object.keys(st.draws)) if (Number(k) < cur - TREND_KEEP) delete st.draws[k];
  for (const k of Object.keys(st.dx || {})) if (Number(k) < cur - 40) delete st.dx[k];
  st.now = latest.t; st.head = latest.n;
  return dirty;
}

const dai = (wei) => Number(BigInt(wei) / 10n ** 14n) / 10000; // 给页面显示用，4 位小数
const ail6 = (wei) => Number(BigInt(wei) / 10n ** 12n) / 1e6; // AiLGNS 显示 6 位小数
// 给页面的公开数据（不带任何人的余额表）
// 在路上的票款（DAI）：FLOW_START 之后卖出的票 × 0.9 − 这之后机器人已经转进奖池钱包的。机器人每 5 分钟转一次，转到了这个数就归零
export function transitOf(st) {
  return 0; /* 站长 2026-11-15：票款不再自动转进奖池钱包（奖池由团队注入），没有「在路上的钱」了，页面和提醒都只认钱包里实际有的 */
}
/* 🧾 每期明细（站长 2026-11-28：「最近几期结果这里能不能详细一点，谁押注了什么，中了什么，多少金额」）。都是链上公开的下注记录：
   bets 按「钱包 + 数字」合并成 [钱包, 数字, 票数]（票多的在前）；pays = [钱包, 中了多少 DAI, 已发多少 AiLGNS（还没发是 0）, 发奖交易]（中得多的在前） */
function whoOf(st, x) {
  const m = {};
  for (const y of x.bets || []) { const k = y[0] + ":" + y[1]; m[k] = (m[k] || 0) + y[2] + (y[4] || 0) + (y[5] || 0); }
  const bets = Object.keys(m).map((k) => { const i = k.lastIndexOf(":"); return [k.slice(0, i), Number(k.slice(i + 1)), m[k]]; }).sort((p, q) => q[2] - p[2]);
  const pays = Object.keys(x.pay || {}).map((a) => { const g = (st.paid || {})[x.r + ":" + a]; return [a, dai(x.pay[a]), g ? ail6(g[0]) : 0, g ? g[1] : ""]; }).sort((p, q) => q[1] - p[1]);
  return { bets, pays };
}
export function view(st, trial) {
  const cur = Math.floor(st.now / ROUND), bets = st.rounds[cur] || [], by = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  let tk = 0, tk2 = 0, tk3 = 0; const owe = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // owe = 这个数字开出来，这一期要发多少 DAI（1.9 的票和 9.5 的票分开算；最老的票分的是老奖池，不在这里）
  for (const x of bets) { by[x[1]] += x[2] + (x[4] || 0) + (x[5] || 0); tk += x[2]; tk2 += x[4] || 0; tk3 += x[5] || 0; owe[x[1]] += Number(BigInt(x[4] || 0) * win2Of(cur) + BigInt(x[5] || 0) * WINN) / 1e18; }
  const sum = (o) => Object.values(o || {}).reduce((t, x) => t + x, 0), left1 = sum(st.bal), left2 = sum(st.bal2), left3 = sum(st.bal3), split = v4(cur);
  const trend = []; // 走势图用：[期号, 开奖数字]，从旧到新；中间没人打开网站的那几期可能没记到，就跳过
  for (let rid = cur - TREND_KEEP; rid < cur; rid++) if (rid in st.draws) trend.push([rid, st.draws[rid]]);
  const draws = [];
  for (let rid = cur - 1; rid >= cur - 8; rid--) draws.push({ r: rid, d: rid in st.draws ? st.draws[rid] : null, h: st.dx && st.dx[rid] ? st.dx[rid][0] : null, b: st.dx && st.dx[rid] ? st.dx[rid][1] : null });
  return {
    open: true, trial: !!trial, now: st.now, r: cur, ends: (cur + 1) * ROUND,
    v2: !!(V2_START && st.head >= V2_START), cap2: split ? CAPN : cap2Of(cur), payx: split ? Number(WINN) / 1e18 : Number(win2Of(cur)) / 1e18, v3: v3(cur), v4: split, payOld: split ? Number(win2Of(cur)) / 1e18 : 0, capOld: split ? cap2Of(cur) : 0, need: Math.max.apply(null, owe), capd: capdOn(cur) && st.capd && st.capd[cur] !== undefined ? st.capd[cur] : null, capdPct: CAPD_ROUND ? CAPD_BP / 100 : 0, capdAt: CAPD_ROUND ? CAPD_ROUND * ROUND : 0, multi: st.head >= MULTI_START, transit: transitOf(st), // 新规则生效了没有；cap2 = 每个钱包每期最多押几张新票；multi = 一笔能不能押多个数字 // v4 = 老票 1.9 / 新票 9.5 分开了：cap2、payx 说的是新票，capOld、payOld 说的是 1.9 的老票；need = 这一期最坏要发多少
    carry: dai(st.carry), pot: dai(BigInt(st.carry) + BigInt(tk) * POT), tk, tk2: tk2 + tk3, by, draws, trend, // pot / tk = 老奖池和这一期压的老票；tk2 = 这一期压的新票
    done: st.done.slice(-10).reverse().map((x) => ({ r: x.r, d: x.d, tk: x.tk, tk2: (x.tk2 || 0) + (x.tk3 || 0), pot: dai(x.pot), win: x.win, win2: (x.win2 || 0) + (x.win3 || 0), winners: Object.keys(x.pay).length, who: whoOf(st, x) })),
    sold: st.sold, names: st.names, left: left1 + left2 + left3, left1, left2, left3, oldVoid: oldVoid(cur) ? (st.oldVoid || { r: OLD_VOID_ROUND }) : null, oldVoidAt: OLD_VOID_ROUND ? OLD_VOID_ROUND * ROUND : 0, // oldVoid = 老票已作废（页面规则只讲一种票）；oldVoidAt = 作废时间（秒），没到点时页面提前说
    paid: dai(st.paidAll != null ? st.paidAll : paidInit(st)), // 累计该发的奖（DAI）
  };
}
// 一个钱包自己的：还剩几票、每一笔下注的结果
export function mine(st, a) {
  const bets = [];
  for (const rid of Object.keys(st.rounds)) for (const x of st.rounds[rid]) if (x[0] === a) bets.push({ r: Number(rid), d: x[1], n: x[2] + (x[4] || 0) + (x[5] || 0), n2: x[4] || 0, n3: x[5] || 0, tx: x[3], st: "wait" });
  for (const x of st.done) {
    const hits = x.bets.filter((y) => y[0] === a && y[1] === x.d);
    const mineN = hits.reduce((t, y) => t + y[2], 0), mine2 = hits.reduce((t, y) => t + (y[4] || 0), 0), mine3 = hits.reduce((t, y) => t + (y[5] || 0), 0);
    const all = x.pay[a] ? BigInt(x.pay[a]) : 0n, old = all - BigInt(mine2) * win2Of(x.r) - BigInt(mine3) * WINN; // 这一期我一共中了多少；其中老奖池分到的那部分
    const got = (st.paid || {})[x.r + ":" + a]; // 这一期机器人已经发给我的 AiLGNS（链上记录）；同一期中了好几笔就按金额摊开显示
    for (const y of x.bets) if (y[0] === a) {
      const hit = y[1] === x.d && all > 0n, n2 = y[4] || 0, n3 = y[5] || 0;
      const p = hit ? (mineN ? old * BigInt(y[2]) / BigInt(mineN) : 0n) + BigInt(n2) * win2Of(x.r) + BigInt(n3) * WINN : 0n;
      bets.push({ r: x.r, d: y[1], n: y[2] + n2 + n3, n2, n3, tx: y[3], st: y[1] === x.d ? "win" : "lose", open: x.d, pay: hit ? dai(p) : 0, ail: hit && got ? ail6(BigInt(got[0]) * p / all) : 0, ptx: hit && got ? got[1] : "" });
    }
  }
  bets.sort((x, y) => y.r - x.r);
  return { a, left: (st.bal[a] || 0) + ((st.bal2 || {})[a] || 0) + ((st.bal3 || {})[a] || 0), left1: st.bal[a] || 0, left2: (st.bal2 || {})[a] || 0, left3: (st.bal3 || {})[a] || 0, bets: bets.slice(0, 30) };
}
