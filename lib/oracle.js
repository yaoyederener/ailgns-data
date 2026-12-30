// 🔮 AiLGNS 每日预言家：猜今晚 AiLGNS 价格（3 位小数），晚上 9–10 点随机一刻的链上价格开奖
// 奖金 = 前一天域名收入 × 20%：10% 给当天最接近的人，90% 滚进超级大奖池；猜中 3 位小数完全一样的人平分大奖池，没人中就一直滚
// KV：
//   or:g:<日期>:<主名字>  = { a, name, tier, ps: [[价格×1000, 提交时间]] }  这一轮的预测（一个主名字一个键，避免同时提交互相覆盖）
//   or:res:<日期>         = 开奖结果；or:last = 最近一次结果；or:pool = { pool }（超级大奖池，DAI）
//   or:pay                = [{ id, day, a, name, kind, amt, tx? }] 待发 / 已发奖金（发奖程序读这个）
//   or:wins               = { 主名字: [最接近次数, 大奖次数] } 预言家榜
import { rpcFetch } from "./rpcfetch.js";
import { isStolen } from "./stolen.js";
import { RPCS } from "./teamlib.js";
import { banned } from "./ban.js";
import { loadTotal } from "./honor.js";
import { credOf, KING_MIN_LV } from "./cred.js";
import { batch, hasDailyTag } from "./fast.js";

export const PAIR = "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0"; // AiLGNS/DAI 池子：token0 = AiLGNS，token1 = DAI
export const NAMES = { ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988" }; // 暂定只有 .ailgns 能参加（.lgns 合约 0x93af23fe… 先不算）
export const SHARE = 0.7, CLOSEST = 0.1, SECOND = 0.05; // 域名收入拿 70%（2026-11-05 起，之前 20%）全部进奖池；每晚开奖：最接近的拿奖池总额 10%，第二接近的（另一个名字）拿 5%，猜中 3 位小数的平分剩下的
export const KING = 0.3, KING_SPLIT = [0.5, 0.3, 0.2], CYC0 = "2026-11-05"; // （旧规则，留着兼容老结果）
// 💰 贡献王（站长 2026-11-08 定稿，规则会随数据继续优化）：按周结算（周一到周日，周日揭晓时发，不用等有人猜中大奖）；
//    奖池 30% 给本周 OTC 手续费前 3，按各自手续费占比分；每人最多拿回自己付的手续费 KING_CAP 倍（防左手倒右手刷单）；认证商家（lib/cred.js KING_MIN_LV）以上、且钱包绑定了域名（设了主名字）才进榜。
export const KING_CAP = 3, KING_TOP = 3, KING_BADGE_DAYS = 7;
// 2026-11-10 起（站长 2026-11-08 定）：周榜的钱不再从奖池余额出，改从「本周新进奖池的钱」里出 KING_IN 比例；大奖池只进不出，只在有人猜中大奖时清空
export const KING_IN = 0.15, KING_IN_FROM = "2026-11-10", KING_REAL_FROM = "2026-11-15";
export const KING_OFF_FROM = "2026-11-15"; /* 站长 2026-11-15 凌晨：贡献王取消，原定的最后一期也不结算了；奖池里的钱全部留给大奖 */
export const kingOn = (day) => day < KING_OFF_FROM;
export async function weekInflow(kv, from, to) { let t = 0; for (let d = from; d <= to; d = addDay(d, 1)) t += (await allotOf(kv, d)).allot; return cents(t); } // 本周每天进奖池的钱（域名收入 × 70%）加起来
export async function kingBudget(kv, from, to, held) { // 这一周周榜能分的总额 + 按哪条规则
  if (to < KING_IN_FROM) return { total: Math.floor(held * KING * 100) / 100, mode: "held", base: held, rate: KING };
  const inflow = await weekInflow(kv, from, to), want = cents(inflow * KING_IN), have = cents(Math.max(0, Number(held) || 0));
  /* 站长 2026-11-15「按实际余额发」：奖池改由团队注入后，公式算出来的数可能比奖池钱包里的钱多；多了就只分钱包里实际有的，三人照旧按占比分 */
  if (to >= KING_REAL_FROM && want > have) return { total: have, mode: "wallet", base: inflow, rate: KING_IN, want };
  return { total: want, mode: "inflow", base: inflow, rate: KING_IN };
}
// 站长 2026-11-13 定：贡献王周奖太高、不公平 → 11-15（周日）发完最后一期就取消。DAILY_FROM（周一）起改成「每日前三」：
// 每晚离揭晓价最近的 3 个名字各 DAILY_PRIZE DAI（照旧发 AiLGNS），只从当天新进奖池的钱里出（当天进账不够 60 就三人平分当天进账），大奖池只进不出；
// 中了每日奖冷却 DAILY_COOL_DAYS 天（只停每日奖，照样能猜大奖）；领奖照旧 3 天内先烧 1 枚创世名。天眼通 / 地灵通并进每日前三，大奖整池归神算子。
export const DAILY_FROM = "2026-11-16", DAILY_PRIZE = 20, DAILY_TOP = 3, DAILY_COOL_DAYS = 7;
// 站长 2026-12-20 定：取消每天发的 20 DAI「每日前三」奖，只有完全猜中 4 位小数「神算子」才发奖（100% 平分整个大奖池），
// 没人完全猜中则全部留在奖池持续滚大，且不复活老规则的天眼通（10%）/ 地灵通（5%）/ 贡献王（30%）。
export const DAILY_OFF_FROM = "2026-12-20";
export const dailyOn = (day) => day >= DAILY_FROM && day < DAILY_OFF_FROM;
export const jackpotOnly = (day) => day >= DAILY_OFF_FROM;
export const DRAW_H = 21; // 北京时间 21:00–22:00 开奖窗口
export const MAX_GUESS = 5; // 单钱包每轮上限（2026-11-05 站长定：防大户碾压）
export const COOL_FOREVER = "9999-12-31"; // 中奖（三个奖都算）后，这个名字和这个钱包都永久不能再参加；想再玩要用新钱包、买新的创世域名（站长 2026-11-05 定）
export const FIRST_DAY = "2026-11-06";
export const SEED_DAY = "2026-11-04"; // 开局奖池：11 月 4 日域名收入 × 20% 全部进超级大奖池（那天不开奖，没有「最接近」奖） // 第一期开奖（奖金 = 11 月 5 日域名收入 × 20%：发奖程序从 11 月 5 日 0 点起留奖金）
const SKIP = new Set(["0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", "0x89dd06754bb239b6c4c92bc47c8fa72889084e27"]); // 站长钱包不参加
const H = 3600e3;

export const bjDay = (ms) => new Date(ms + 8 * H).toISOString().slice(0, 10);
export const drawStart = (day) => Date.parse(day + "T" + String(DRAW_H).padStart(2, "0") + ":00:00+08:00");
const addDay = (day, n) => bjDay(Date.parse(day + "T12:00:00+08:00") + n * 24 * H);
// 现在提交算哪一轮：晚上 9 点前 = 今晚，9 点后 = 明晚
// 站长 2026-11-09 定：11 月 10 日起早 9 点封卷，锁定 12 小时（封卷后提交的算下一期）；揭晓仍是 21:00–22:00。之前的轮次还是晚 9 点封卷
// 站长 2026-11-11 定：12 小时太长，11 月 12 日起改下午 3 点封卷、锁定 6 小时试一下；揭晓时间不变
const atH = (day, h) => Date.parse(day + "T" + String(h).padStart(2, "0") + ":00:00+08:00");
export const CUT_FROM = "2026-11-10", CUT_H_OLD = 9, CUT_FROM2 = "2026-11-12", CUT_H = 15;
export const cutoffAt = (day) => (day >= CUT_FROM2 ? atH(day, CUT_H) : day >= CUT_FROM ? atH(day, CUT_H_OLD) : drawStart(day));
export function openRound(now = Date.now()) { const d = bjDay(now), r = now < cutoffAt(d) ? d : addDay(d, 1); return r < FIRST_DAY ? FIRST_DAY : r; }
export const prevDay = (day) => addDay(day, -1);
// 🎚️ 难度（站长 2026-11-13 定）：11-13 那期 608 人猜、3 位小数被猜中的概率已到七成，大奖池一晚清空。DEC4_FROM 那一轮起改猜 4 位小数（难 10 倍）；之前的轮次和老结果照旧 3 位
/* 站长 2026-11-14 晚：11-14 那期又被猜中（487 个预测，elonmosk 猜中 854.686），「赶紧上线 4 位数版本」→ 提前一轮，11-15 那一轮（当时正开放着）起就猜 4 位 */
export const DEC4_FROM = "2026-11-15";
/* 4 位小数的轮次里，存的预测都按 ×10000 的整数。11-15 那一轮改规则之前已经交上来的是 ×1000（没有 sc 标记）：读出来时末位补 0（×10），
   并记上 was3（改之前交的）。之后新交的、改过的记录都带 sc: 10000，不会再乘第二次。 */
export function normG(g, day) {
  if (!g || !Array.isArray(g.ps) || decOf(day) !== 4 || g.sc === 10000) return g;
  return { ...g, ps: g.ps.map((x) => [x[0] * 10, x[1]]), sc: 10000, was3: true };
}
export const decOf = (day) => (String(day || "") >= DEC4_FROM ? 4 : 3);
export const scOf = (day) => (decOf(day) === 4 ? 10000 : 1000);
export const fmtP = (m, day) => (m / scOf(day)).toFixed(decOf(day)); // day 不给 = 老的 3 位

// 🚑 2026-11-30：每个节点最多等 RPC_WAIT 毫秒。以前没有上限：某个节点从香港机房连过去不回话时，整个请求一直挂着（经香港转发 60 秒超时）
const RPC_WAIT = 6000;
const rpcSig = () => { try { return typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(RPC_WAIT) : undefined; } catch (e) { return undefined; } };
export async function rpc(method, params) {
  let err;
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const r = await fetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: rpcSig() });
      const j = await r.json();
      if (j.result !== undefined && j.result !== null) return j.result;
      err = new Error((j.error && j.error.message) || "rpc");
    } catch (e) { err = e; }
  }
  throw err;
}
// 价格（DAI / AiLGNS）× sc（默认 1000 = 3 位小数；4 位小数的轮次传 10000），四舍五入到整数；block 不给就是最新
export async function priceMilli(block, sc = 1000) {
  const r = (await rpc("eth_call", [{ to: PAIR, data: "0x0902f1ac" }, block ? "0x" + block.toString(16) : "latest"])).slice(2);
  const ail = BigInt("0x" + r.slice(0, 64)), dai = BigInt("0x" + r.slice(64, 128));
  return { m: Number((dai * 2n * BigInt(sc) + ail) / (2n * ail)), raw: Number((dai * 1000000n) / ail) / 1e6, ail: r.slice(0, 64), dai: r.slice(64, 128) };
}
const blk = async (n) => { const b = await rpc("eth_getBlockByNumber", [n === "latest" ? n : "0x" + n.toString(16), false]); return { n: parseInt(b.number, 16), t: parseInt(b.timestamp, 16), h: b.hash }; };
// 第一个时间 ≥ ts（秒）的区块：先按出块速度估，再逐步校正（Anubis 大约 1 秒一块）
async function blockAt(ts, latest) {
  let lo = 0, hi = latest.n, g = Math.max(1, Math.min(latest.n, latest.n - Math.round(latest.t - ts)));
  for (let i = 0; i < 30 && hi - lo > 1; i++) {
    const b = await blk(g);
    if (b.t >= ts) hi = b.n; else lo = b.n;
    const step = Math.round(ts - b.t);
    g = Math.min(hi - 1, Math.max(lo + 1, b.n + (step === 0 ? (b.t >= ts ? -1 : 1) : step)));
    if (g <= lo || g >= hi) g = Math.floor((lo + hi) / 2);
  }
  return hi;
}

// .ailgns 主名字；没有返回 ""
export async function primaryName(a) {
  for (const [t, c] of Object.entries(NAMES)) {
    const r = await rpc("eth_call", [{ to: c, data: "0xf5c57382" + a.slice(2).padStart(64, "0") }, "latest"]);
    const w = r.slice(2), off = parseInt(w.slice(0, 64), 16) * 2, len = parseInt(w.slice(off, off + 64), 16);
    const s = new TextDecoder().decode(new Uint8Array((w.slice(off + 64, off + 64 + len * 2).match(/../g) || []).map((x) => parseInt(x, 16))));
    if (s && banned(s)) return ""; // 🚫 涉政名字：本站不显示，当没主名字处理
    if (s) return s + "." + t;
  }
  return "";
}
// 一批地址「有没有本站域名」（荣耀榜用，站长 2026-11-20：上榜必须有域名）。和页面上显示名字的规则对齐（scan.js lookup）：
// 一批地址「有没有 .ailgns 主名字」（农场用，站长 2026-11-25：绑定主域名才能玩、才能上榜）。一次请求查一批；
// 返回 { 地址: "1" 或 "" }；哪个地址没读到就不在返回里（调用方当「还不知道」，不能当成没有）
export async function primaryFlags(addrs) {
  const out = {};
  for (let i = 0; i < addrs.length; i += 100) {
    const part = addrs.slice(i, i + 100);
    const body = JSON.stringify(part.map((a, k) => ({ jsonrpc: "2.0", id: k, method: "eth_call", params: [{ to: NAMES.ailgns, data: "0xf5c57382" + a.slice(2).padStart(64, "0") }, "latest"] })));
    let res = null;
    for (let k = 0; k < RPCS.length * 2 && !res; k++) {
      try { const r = await rpcFetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body }); const j = await r.json(); if (Array.isArray(j)) res = j; } catch (e) { res = null; }
    }
    for (const x of res || []) {
      const pr = x && typeof x.result === "string" ? x.result : "", a2 = part[x && x.id];
      if (!a2 || pr.length < 130) continue;
      const w = pr.slice(2), off = parseInt(w.slice(0, 64), 16) * 2, len = parseInt(w.slice(off, off + 64), 16);
      const name = new TextDecoder().decode(new Uint8Array((w.slice(off + 64, off + 64 + len * 2).match(/../g) || []).map((y) => parseInt(y, 16))));
      out[a2] = name && !banned(name) ? "1" : "";
    }
  }
  return out;
}
// 钱包名下有 .ailgns / .lgns 域名就算；主名字是被屏蔽的名字（页面不显示）时，名下要另有别的域名才算。
// 一次请求查一批；返回 { 地址: "1" 或 "" }；哪个地址没读全就不在返回里（调用方当「还不知道」）
const LGNS_NAMES = "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3";
export async function domainFlags(addrs) {
  const out = {};
  for (let i = 0; i < addrs.length; i += 100) {
    const part = addrs.slice(i, i + 100), calls = [];
    part.forEach((a) => { const w = a.slice(2).padStart(64, "0"); calls.push({ to: NAMES.ailgns, data: "0xf5c57382" + w }, { to: NAMES.ailgns, data: "0x70a08231" + w }, { to: LGNS_NAMES, data: "0x70a08231" + w }); });
    const body = JSON.stringify(calls.map((c, k) => ({ jsonrpc: "2.0", id: k, method: "eth_call", params: [c, "latest"] })));
    let res = null;
    for (let k = 0; k < RPCS.length * 2 && !res; k++) {
      try { const r = await rpcFetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body }); const j = await r.json(); if (Array.isArray(j)) res = j; } catch (e) { res = null; }
    }
    const by = {};
    for (const x of res || []) if (typeof x.result === "string" && x.result.length >= 66) by[x.id] = x.result;
    part.forEach((a, n) => {
      const pr = by[n * 3], b1 = by[n * 3 + 1], b2 = by[n * 3 + 2];
      if (!pr || !b1 || !b2 || pr.length < 130) return;
      const w = pr.slice(2), off = parseInt(w.slice(0, 64), 16) * 2, len = parseInt(w.slice(off, off + 64), 16);
      const name = new TextDecoder().decode(new Uint8Array((w.slice(off + 64, off + 64 + len * 2).match(/../g) || []).map((y) => parseInt(y, 16))));
      const own = Number(BigInt(b1) + BigInt(b2));
      out[a] = (name && banned(name) ? own >= 2 : own >= 1) ? "1" : "";
    });
  }
  return out;
}
// 参加资格（满足其一）：① 主名字是创世域名（.ailgns 付费注册的前 1 万个）② OTC 累计成交满 5 万 DAI（和会员卡、荣耀榜同一口径）
// （③ 当天又改成「持有至少 5 枚普通域名」，见下面 heldNames；plainRegs 这个「注册过几个」的数法留着备查，不再决定资格）
// ③ 2026-11-21 站长加一条路（「要注册 5 个普通域名才能参与每日预言家」「多一条路」）：这个钱包累计注册满 5 个普通 .ailgns 域名（付费注册、不在创世 1 万个里的；
//    按注册记录数，注册到这个钱包名下的才算，买来的、别人转来的不算；注册后卖掉 / 转走 / 销毁不影响）。原来两条照旧。
export const PLAIN_MIN = 5;
/* 🎫 站长 2026-11-30：「以后参与的人需要注册一个普通域名，每个普通域名可以预测 5 次，转送不算，买的也不算，创世域名永久参与，之前注册 5 个也永久参与，
   以后想参与必须买普通域名，且次数用完就必须重新注册」→ QUOTA_FROM 那一轮起，每日预言家的资格改成（都要先有 .ailgns 主名字，没变）：
     ① 永久参加：钱包里持有至少 1 枚创世域名（没变）；或者「老玩家」——那一轮开放之前就自己注册、现在还在手里的普通域名满 PLAIN_MIN 枚（就是旧规则第 ③ 条的人）
     ② 其余的人按次数：这个钱包自己注册过几个普通域名（plainRegs：注册到自己名下的才算，买来的、别人转来的不算；之前注册的也算）× PER_NAME 次；
        每提交 1 个预测价格用掉 1 次（or:qu:<钱包> = { u: 已用 }），用完要再注册。每轮最多几个价格照旧按主名字档位（quota）。
     ③「OTC 累计成交满 5 万」不再单独算资格（站长原话「以后想参与必须买普通域名」）；想留着把 OTC_KEEP 改成 true（当永久参加算）。
   之前的轮次照旧规则。老玩家那条线的区块 = QUOTA_FROM 那一轮开放那一刻（oldBlockOf，只找一次，记在 KV or:quota:blk，不过期） */
/* 站长 2026-11-30 中午（上线后一小时）：「立刻改」→ 不等 12-02 那一轮了，当场生效：QUOTA_FROM 改成正开着的这一轮（11-30），
   老玩家那条线直接写死成改规则这一刻的区块 QUOTA_BLOCK（不再去找「那一轮开放那一刻」，否则昨天下午 3 点到现在注册的会被算成新注册的）。
   这一轮改之前已经交上来的预测照常有效、不扣次数（or:qu 从 0 记起） */
export const QUOTA_FROM = "2026-11-30", QUOTA_BLOCK = 20442769, PER_NAME = 5, OTC_KEEP = false;
export const quotaOn = (round) => round >= QUOTA_FROM;
async function oldBlockOf(kv) {
  if (QUOTA_BLOCK > 0) return QUOTA_BLOCK;
  const k = "or:quota:blk", c = await kv.get(k);
  if (c && Number(c) > 0) return Number(c);
  const at = cutoffAt(prevDay(QUOTA_FROM));
  if (Date.now() < at) return 0;
  const b = await blockAt(at / 1000, await blk("latest"));
  try { await kv.put(k, String(b)); } catch (e) { /* 记不上下次再找 */ }
  return b;
}
export async function quotaUsed(kv, a) { const r = await kv.get("or:qu:" + a, "json"); return Math.max(0, Math.floor(Number(r && r.u) || 0)); }
export async function quotaAdd(kv, a, n) { const u = (await quotaUsed(kv, a)) + n; await kv.put("or:qu:" + a, JSON.stringify({ u, t: Date.now() })); return u; }
// 纯计算（方便单独测）：新规则下这个钱包算哪一类。perm = "gen" 持有创世 / "old5" 老玩家 / "otc"（OTC_KEEP 开着时）/ "" 按次数
export function quotaOf(o) {
  const perm = o.gen ? "gen" : o.old >= PLAIN_MIN ? "old5" : OTC_KEEP && o.vol >= OTC_MIN ? "otc" : "";
  const total = (o.regs || 0) * PER_NAME, used = perm ? 0 : o.used || 0;
  return { perm, regs: o.regs || 0, per: PER_NAME, total, used, left: perm ? 0 : Math.max(0, total - used), old: o.old || 0 };
}
// 纯计算（方便单独测）：.ailgns 的 NameRegistered 快照 → 这个钱包注册过几个普通域名。哪些算创世和 genesisNo 同一个数法（先到的前 1 万个付费注册）
export function plainRegs(l, a) {
  const pad = "0x" + String(a || "").toLowerCase().slice(2).padStart(64, "0"), g = {};
  let n = 0, mine = 0;
  for (const x of l || []) {
    if (!x || !x[1] || !x[2]) continue;
    const k = x[1][1], paid = BigInt("0x" + x[2].slice(66, 130)) > 0n;
    if (!g[k] && paid && n < GENESIS) { g[k] = ++n; continue; } // 这一条是创世注册
    if (paid && x[1][2] && x[1][2].toLowerCase() === pad) mine++;
  }
  return mine;
}
/* 🏷 站长 2026-12-03：「可以，改」（问的是「改成只有从每日预言家入口注册的名字才给预测次数，可以吗？」）。
   起因：每日奖池几乎不涨——11-25 起只有从每日预言家入口注册的注册费（95%）进这个池，可客户都走批量注册（票款进极速池），预测次数却照样每个名字送 5 次，没人需要走每日入口。
   TAG_BLOCK 这个区块起注册的普通域名，只有【从每日预言家入口注册的】才给预测次数：注册交易带 AILDAILY 记号（names.js 加的；和 lib/fast.js hasDailyTag、monita 转钱机器人同一个认法，
   也就是「注册费 95% 进每日奖池」的那些注册）。批量注册（极速票）、域名页普通注册、机器人代注册、用 LGNS 付的，TAG_BLOCK 起都不再给次数。
   TAG_BLOCK 之前注册的照旧都算（已经拿到的次数不收回）；创世 / 老玩家永久参加不变。0 = 还没开闸，一切照旧。 */
export const TAG_BLOCK = 20703060; // 2026-12-03 16:30 BJ
const TAG_STEP = 40; // 一次请求最多核对多少个区块里的注册（一个区块一条读链，合成一批发出去）
// 纯计算（方便单独测）：和 plainRegs 同一个数法，只是把 cut 区块起注册的另外列出来（还要看交易带不带每日入口记号）。cut = 0 → 全算 pre。post = [[区块, 名字哈希], …]，从早到晚
export function plainRegsSplit(l, a, cut) {
  const pad = "0x" + String(a || "").toLowerCase().slice(2).padStart(64, "0"), g = {}, post = [];
  let n = 0, pre = 0;
  for (const x of l || []) {
    if (!x || !x[1] || !x[2]) continue;
    const k = x[1][1], paid = BigInt("0x" + x[2].slice(66, 130)) > 0n;
    if (!g[k] && paid && n < GENESIS) { g[k] = ++n; continue; } // 这一条是创世注册
    if (paid && x[1][2] && x[1][2].toLowerCase() === pad) { if (cut > 0 && Number(x[0]) >= cut) post.push([Number(x[0]), String(k).toLowerCase()]); else pre++; }
  }
  post.sort((p, q) => p[0] - q[0]);
  return { pre, post };
}
// 这个钱包 TAG_BLOCK 起自己注册的普通域名（post）里，几个是从每日预言家入口注册的（n）、几个不是（o）、几个还没核对完（pend）。
// 一笔注册带不带记号定了就不会变，核对过的记在 KV：or:tg:<钱包> = { g: 开闸区块, b: 核对到哪个区块（含）, n, o }。
// 按区块从早到晚核对，一次最多 TAG_STEP 个区块；哪个区块对不上（节点还没有这条记录 / 交易读不到 / 读链失败）就停在它前面，下一次请求接着来。
// 没核对完的先不给次数——宁可晚给，不能错给。rd = 批量读链（测试时换成假的），cut 只在测试时传
export async function tagRegs(kv, a, post, rd = batch, cut = TAG_BLOCK) {
  const key = "or:tg:" + a;
  let st = null; try { st = await kv.get(key, "json"); } catch (e) { st = null; }
  if (!st || st.g !== cut) st = { g: cut, b: 0, n: 0, o: 0 };
  const todo = (post || []).filter((p) => p[0] > st.b);
  if (!todo.length) return { n: st.n, o: st.o, pend: 0 };
  const blocks = [...new Set(todo.map((p) => p[0]))].slice(0, TAG_STEP), padA = "0x" + String(a).toLowerCase().slice(2).padStart(64, "0");
  let moved = false;
  try {
    const logs = await rd(blocks.map((b) => ["eth_getLogs", [{ address: NAMES.ailgns, fromBlock: "0x" + b.toString(16), toBlock: "0x" + b.toString(16), topics: [T_REG, null, padA] }]]));
    const txOf = {}; // "区块:名字哈希" → 这笔注册的交易
    logs.forEach((ls, i) => (ls || []).forEach((l) => { txOf[blocks[i] + ":" + String(l.topics[1]).toLowerCase()] = String(l.transactionHash).toLowerCase(); }));
    const hs = [...new Set(Object.values(txOf))], txs = hs.length ? await rd(hs.map((h) => ["eth_getTransactionByHash", [h]])) : [], tag = {};
    hs.forEach((h, i) => { tag[h] = txs[i] ? (hasDailyTag(txs[i]) ? 1 : 0) : -1; });
    for (const b of blocks) {
      const mine = todo.filter((p) => p[0] === b);
      if (mine.some((p) => { const h = txOf[b + ":" + p[1]]; return !h || tag[h] < 0; })) break;
      for (const p of mine) { if (tag[txOf[b + ":" + p[1]]] === 1) st.n++; else st.o++; }
      st.b = b; moved = true;
    }
  } catch (e) { /* 读链失败：这一次先不动，下次再核对 */ }
  if (moved) { try { await kv.put(key, JSON.stringify(st)); } catch (e) { /* 记不上，下次重新核对，结果一样 */ } }
  return { n: st.n, o: st.o, pend: (post || []).filter((p) => p[0] > st.b).length };
}
export const OTC_MIN = 50000, GENESIS = 10000;
const T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
// 2026-11-21 站长再改（看了没资格的提示后）：「规则改下：至少持有 1 枚创世域名」「至少持有 5 枚普通域名」→ 资格看钱包里**现在持有**的 .ailgns 名字，不再看主名字、也不再看注册过几个：
//   ① 持有至少 1 枚创世域名（不用设成主名字）  ② OTC 累计成交满 5 万 DAI（没变）  ③ 持有至少 5 枚普通域名（买来的也算）
// 怎么算「持有」（防倒手，和原来主名字那条「本轮开放后才转进来的要等下一轮」同一个规矩）：
//   · 名字现在在这个钱包里（挂在市场里的在市场合约名下，不算；烧掉的不算）；
//   · 自己注册的马上算；买来 / 别人转来的，要在本轮开放（上一轮封卷）之前就到了才算，本轮才到的下一轮算；
//   · 中过奖的创世域名（or:cool 里按名字停赛的）不再算数，转到哪个钱包都一样。
// 2026-11-23 站长再改（堵「批量注册 → 极速票用完 → 空名字便宜卖给别人拿资格，奖池一分钱没涨」）：③ 普通域名这条路只认**自己注册的**——
//   名字现在在这个钱包里，而且最近一次注册就是注册到这个钱包名下（自己点、机器人代注册、别人替你注册到你名下都算）；买来的、别人转来的不算。
//   自己注册的挂到市场再撤回来，仍算自己注册的（本轮才撤回来的照旧等下一轮）。创世域名不变：持有就算，买来的也算（2026-11-23 承诺过永久有效）。
// 纯计算（方便单独测）：Transfer / NameRegistered 快照 → 这个钱包现在手里的名字 { gen: [{ no, label, b, mint }], plain: [{ label, b, mint, self }] }
//   b = 最后一次转进来的区块；mint = 是注册铸造来的；self = 最近一次注册是注册到这个钱包名下。哪些算创世和 genesisNo 同一个数法；烧进过黑洞的名字永久不算创世。
export function heldNames(xf, rg, a) {
  const me = "0x" + String(a || "").toLowerCase().slice(2).padStart(64, "0"), dead64 = "0x" + DEAD.slice(2).padStart(64, "0");
  const g = {}, label = {}, last = {}, burnt = {}, regTo = {}, regAt = {};
  let n = 0;
  for (const x of rg || []) {
    if (!x || !x[1] || !x[2]) continue;
    const k = x[1][1].toLowerCase();
    label[k] = decLabel(x[2]);
    regTo[k] = String(x[1][2] || "").toLowerCase(); // 最近一次注册到谁名下（过期后被别人重新注册的，以后一次为准）
    regAt[k] = Number(x[0]) || 0; // 最近一次注册在哪个区块（2026-11-30：分「老玩家」用）
    if (!g[k] && BigInt("0x" + x[2].slice(66, 130)) > 0n && n < GENESIS) g[k] = ++n;
  }
  for (const l of (xf || []).slice().sort((p, q) => p[0] - q[0])) {
    const t = l && l[1]; if (!t || !t[3] || !t[2]) continue;
    const id = t[3].toLowerCase();
    last[id] = l;
    if (t[2].toLowerCase() === dead64) burnt[id] = 1;
  }
  const out = { gen: [], plain: [] };
  for (const id of Object.keys(last)) {
    const l = last[id];
    if (l[1][2].toLowerCase() !== me) continue;
    const nm = label[id]; if (!nm) continue;
    if (isStolen(id)) continue; /* ⚠️ 被盗名单上的域名（lib/stolen.js）：不算创世、也不算普通，换到哪个钱包都一样 */
    const row = { label: nm, b: l[0], mint: /^0x0+$/.test(l[1][1]), self: regTo[id] === me, rb: regAt[id] || 0 };
    if (g[id] && !burnt[id]) out.gen.push(Object.assign(row, { no: g[id] })); else out.plain.push(row);
  }
  out.gen.sort((p, q) => p.no - q.no);
  return out;
}
// 纯计算：手里的名字里，这一轮算数的有几枚。openBlock = 本轮开放那一刻的区块；cooled(名字) = 这个名字中过奖还在停赛
export function countHeld(held, openBlock, cooled, oldBlock) { // oldBlock：这个区块之前自己注册的才算「老玩家」那 5 枚（不知道这个区块时全算，宁可放宽）
  const ok = (r) => r.mint || !(openBlock > 0) || r.b < openBlock;
  const gen = held.gen.filter((r) => !(cooled && cooled(r.label + ".ailgns")));
  const mine = held.plain.filter((r) => r.self); // 普通域名只认自己注册的；pb = 手里买来 / 别人转来的普通域名有几枚（不算数，页面上告诉他）
  return { gh: gen.filter(ok).length, ghWait: gen.filter((r) => !ok(r)).length, ph: mine.filter(ok).length, phWait: mine.filter((r) => !ok(r)).length, pb: held.plain.length - mine.length, old: mine.filter(ok).filter((r) => !(oldBlock > 0) || (r.rb > 0 && r.rb < oldBlock)).length };
}
function decLabel(r) { try { const w = (i) => r.slice(2 + i * 64, 2 + (i + 1) * 64), off = parseInt(w(0), 16) / 32, len = parseInt(w(off), 16), h = r.slice(2 + (off + 1) * 64, 2 + (off + 1) * 64 + len * 2); return len > 0 && len < 200 ? new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)))) : ""; } catch (e) { return ""; } }
/* 🌐「自己注册的名字才算」（站长 2026-11-26：「只有新买的域名才能拥有这些权限，去二级市场购买的没用」「我要加强普通域名的销售，否则游戏玩不下去，没钱给客户发奖」）
   农场、荣耀榜跟每日预言家用同一个数法：名字最近一次注册是注册到这个钱包名下才算（自己点的、机器人代注册的、别人替你注册到你名下的都算）；
   从域名市场买来的、别人转来的不算。创世域名例外：持有就算，买来的也算（创世 1 万个早卖完了，现在只能买；2026-11-23 承诺过创世资格永久有效）。
   · ownIndex(转账快照, 注册快照)：把两份快照理成一张表，一次请求里给很多地址用
   · nameIsOwn(表, 钱包, 名字) → 1 算 / 0 不算 / undefined 快照里还没有这个名字（刚注册的，调用方当「还不知道」）
   · ownsAny(表, 钱包) → 这个钱包手里有没有至少一枚算数的名字（荣耀榜用）
   · selfReg(kv, 钱包) → { name 主名字, ok: true / false / null }：农场进门时查一个人，先问浏览器接口要这枚名字的注册记录（刚注册的也查得到），
     接口不通再退回快照；都读不到返回 null，调用方放行，绝不因为读不到把本来能玩的人挡在外面 */
export function ownIndex(xf, rg) {
  const dead64 = "0x" + DEAD.slice(2).padStart(64, "0"), regTo = {}, gen = {}, idOf = {}, holder = {}, burnt = {}, at = {};
  let n = 0;
  for (const x of rg || []) {
    if (!x || !x[1] || !x[2]) continue;
    const k = x[1][1].toLowerCase(), lb = decLabel(x[2]);
    if (lb) idOf[lb] = k;
    regTo[k] = String(x[1][2] || "").toLowerCase();
    if (!gen[k] && BigInt("0x" + x[2].slice(66, 130)) > 0n && n < GENESIS) gen[k] = ++n;
  }
  for (const l of xf || []) {
    const t = l && l[1]; if (!t || !t[3] || !t[2]) continue;
    const id = t[3].toLowerCase();
    if (t[2].toLowerCase() === dead64) burnt[id] = 1;
    if (at[id] === undefined || l[0] >= at[id]) { at[id] = l[0]; holder[id] = t[2].toLowerCase(); }
  }
  return { regTo, gen, idOf, holder, burnt };
}
const own64 = (a) => "0x" + String(a || "").toLowerCase().slice(2).padStart(64, "0");
function idCounts(ix, id, me) { return !isStolen(id) && (ix.regTo[id] === me || (!!ix.gen[id] && !ix.burnt[id])); }
export function nameIsOwn(ix, a, label) {
  const id = ix.idOf[String(label || "")]; if (!id) return undefined;
  return idCounts(ix, id, own64(a)) ? 1 : 0;
}
export function ownersSet(ix) { // { 钱包（64 位补零的小写）: 1 }：手里至少有一枚算数的名字
  const out = {};
  for (const id of Object.keys(ix.holder)) { const h = ix.holder[id]; if (!out[h] && idCounts(ix, id, h)) out[h] = 1; }
  return out;
}
export async function loadOwnIndex(kv) {
  const both = await nmSnaps(kv), rg = both.snap, xf = both.xsnap; // 和每日预言家共用那份 30 秒的快照（农场、荣耀榜也走这里）
  if (!rg || !rg.l || !rg.l.length || !xf || !xf.l || !xf.l.length) return null;
  return ownIndex(xf.l, rg.l);
}
// 一批地址「手里有没有自己注册的（或创世）名字」→ { 地址: "1" 或 "" }（荣耀榜用；和 domainFlags 同一个返回格式）。快照读不到时退回老办法（有域名就算），不把榜清空
export function ownFlagsOf(kv) {
  return async (addrs) => {
    let ix = null;
    try { ix = await loadOwnIndex(kv); } catch (e) { ix = null; }
    if (!ix) return domainFlags(addrs);
    const set = ownersSet(ix), out = {};
    for (const a of addrs) out[a] = set[own64(a)] ? "1" : "";
    return out;
  };
}
// 一批地址的 .ailgns 主名字（不带后缀）→ { 地址: "名字" 或 "" }；没读到的地址不在返回里
export async function primaryLabels(addrs) {
  const out = {};
  for (let i = 0; i < addrs.length; i += 100) {
    const part = addrs.slice(i, i + 100);
    const body = JSON.stringify(part.map((a, k) => ({ jsonrpc: "2.0", id: k, method: "eth_call", params: [{ to: NAMES.ailgns, data: "0xf5c57382" + a.slice(2).padStart(64, "0") }, "latest"] })));
    let res = null;
    for (let k = 0; k < RPCS.length * 2 && !res; k++) {
      try { const r = await rpcFetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body }); const j = await r.json(); if (Array.isArray(j)) res = j; } catch (e) { res = null; }
    }
    for (const x of res || []) {
      const pr = x && typeof x.result === "string" ? x.result : "", a2 = part[x && x.id];
      if (!a2 || pr.length < 130) continue;
      const w = pr.slice(2), off = parseInt(w.slice(0, 64), 16) * 2, len = parseInt(w.slice(off, off + 64), 16);
      const name = new TextDecoder().decode(new Uint8Array((w.slice(off + 64, off + 64 + len * 2).match(/../g) || []).map((y) => parseInt(y, 16))));
      out[a2] = name && !banned(name) ? name : "";
    }
  }
  return out;
}
// 这枚名字最近一次注册到谁名下（问官方浏览器接口，刚注册的也有）→ 小写地址；没记录返回 ""；接口不通抛错
async function lastRegistrant(id) {
  const r = await fetch("https://browser.anubispace.org/api?module=logs&action=getLogs&fromBlock=0&toBlock=latest&address=" + NAMES.ailgns + "&topic0=" + T_REG + "&topic1=" + id + "&topic0_1_opr=and", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  const j = await r.json(), l = j && j.result;
  if (!Array.isArray(l)) { if (j && /No (logs|records) found/i.test(String(j.message || ""))) return ""; throw new Error("logs"); }
  let best = null;
  for (const x of l) { const tp = (x.topics || []).filter(Boolean); if (tp.length < 3) continue; const b = Number(BigInt(x.blockNumber)); if (!best || b >= best[0]) best = [b, "0x" + String(tp[2]).slice(-40).toLowerCase()]; }
  return best ? best[1] : "";
}
// 🔎 诊断用（站长口令才能调，farm 接口 ?diag=）：把 selfReg 每一步读到了什么原样列出来，查「有名字却进不了农场」
export async function selfRegDiag(kv, a) {
  const out = { a };
  try { out.name = await primaryName(a); } catch (e) { out.nameErr = String((e && e.message) || e); return out; }
  if (!out.name) return out;
  const label = out.name.split(".")[0];
  try {
    const h = Array.from(new TextEncoder().encode(label)).map((x) => x.toString(16).padStart(2, "0")).join("");
    out.id = (await rpc("eth_call", [{ to: NAMES.ailgns, data: "0x5fd846f2" + (32).toString(16).padStart(64, "0") + (h.length / 2).toString(16).padStart(64, "0") + h.padEnd(Math.ceil(h.length / 64) * 64 || 64, "0") }, "latest"])).toLowerCase();
    out.stolen = isStolen(out.id);
  } catch (e) { out.idErr = String((e && e.message) || e); }
  try { const t0 = Date.now(); out.who = await lastRegistrant(out.id); out.whoMs = Date.now() - t0; } catch (e) { out.whoErr = String((e && e.message) || e); }
  try { out.gen = await genesisNo(kv, label); } catch (e) { out.genErr = String((e && e.message) || e); }
  try {
    const ix = await loadOwnIndex(kv);
    if (!ix) out.snap = "none";
    else { const sid = ix.idOf[label]; out.snap = { n: Object.keys(ix.idOf).length, id: sid || null, own: nameIsOwn(ix, a, label), regTo: sid ? ix.regTo[sid] || null : null, gen: sid ? !!ix.gen[sid] : null, burnt: sid ? !!ix.burnt[sid] : null }; }
  } catch (e) { out.snapErr = String((e && e.message) || e); }
  try { const r = await selfReg(kv, a); out.result = r; } catch (e) { out.resultErr = String((e && e.message) || e); }
  try { out.cache = await kv.get("farm:own:" + a); const l = (await kv.get("farm:list", "json")) || {}; out.list = l[a] ? { nm: l[a].nm, nc: l[a].nc, nv: l[a].nv } : null; } catch (e) { out.cacheErr = String(e); }
  return out;
}
export async function selfReg(kv, a) {
  const name = await primaryName(a); // 读不到会抛错，调用方当「不知道」
  if (!name) return { name: "", ok: false };
  const label = name.split(".")[0];
  try {
    const h = Array.from(new TextEncoder().encode(label)).map((x) => x.toString(16).padStart(2, "0")).join("");
    const id = (await rpc("eth_call", [{ to: NAMES.ailgns, data: "0x5fd846f2" + (32).toString(16).padStart(64, "0") + (h.length / 2).toString(16).padStart(64, "0") + h.padEnd(Math.ceil(h.length / 64) * 64 || 64, "0") }, "latest"])).toLowerCase();
    if (isStolen(id)) return { name, ok: false };
    const who = await lastRegistrant(id);
    if (who === String(a).toLowerCase()) return { name, ok: true, src: "logs" };
    if (who) return { name, ok: (await genesisNo(kv, label)) > 0, src: "logs" }; // 不是自己注册的：是创世名也算
  } catch (e) { /* 接口不通：退回快照 */ }
  try {
    const ix = await loadOwnIndex(kv); if (!ix) return { name, ok: null };
    const r = nameIsOwn(ix, a, label);
    return { name, ok: r === undefined ? null : !!r, src: "snap" };
  } catch (e) { return { name, ok: null }; }
}
// 本轮开放那一刻的区块号：一轮只找一次，记在 KV
async function openBlockOf(kv, round) {
  const k = "or:openblk:" + round, c = await kv.get(k);
  if (c && Number(c) > 0) return Number(c);
  const b = await blockAt(cutoffAt(prevDay(round)) / 1000, await blk("latest"));
  try { await kv.put(k, String(b), { expirationTtl: 5 * 86400 }); } catch (e) { /* 记不上下次再找 */ }
  return b;
}
async function genesisNo(kv, label, snap, xsnap) {
  const h = Array.from(new TextEncoder().encode(label)).map((x) => x.toString(16).padStart(2, "0")).join("");
  const id = await rpc("eth_call", [{ to: NAMES.ailgns, data: "0x5fd846f2" + (32).toString(16).padStart(64, "0") + (h.length / 2).toString(16).padStart(64, "0") + h.padEnd(Math.ceil(h.length / 64) * 64 || 64, "0") }, "latest"]);
  const c = snap || (await kv.get("nmlogs:" + NAMES.ailgns + ":" + T_REG.slice(2, 10), "json")) || { l: [] };
  const g = {};
  let n = 0;
  for (const x of c.l) { const k = x[1][1]; if (!g[k] && BigInt("0x" + x[2].slice(66, 130)) > 0n && n < GENESIS) g[k] = ++n; }
  // 🔥 烧进黑洞过的名字永久不算创世（站长 2026-11-09）：哪怕到期后被重新注册
  const xf = xsnap || (await kv.get("nmlogs:" + NAMES.ailgns + ":" + T_XFER.slice(2, 10), "json")) || { l: [] }, dead64 = "0x" + DEAD.slice(2).padStart(64, "0");
  if (xf.l.some((t) => t[1] && t[1][3] && t[1][3].toLowerCase() === id && t[1][2] && t[1][2].toLowerCase() === dead64)) return 0;
  if (isStolen(id)) return 0; /* ⚠️ 主名字是被盗名单上的域名：不算创世 */
  if (g[id]) return g[id];
  const seen = c.l.some((x) => x[1][1] === id);
  return !seen && n < GENESIS ? n + 1 : 0; // 快照还没收进去的新注册：创世名额没满就算创世
}
/* 🚑 2026-11-30 晚（主站一阵一阵 502）：「查我的资格」每次都从 KV 读两份名字记录快照（注册 7MB + 转账 6MB）再解析，一次 3～6 秒；
   晚上开奖人多时它超过香港转发的 30 秒上限，香港 nginx 把源站记成「挂了」，全站跟着 502 几十秒。
   → 两份快照在这个进程里留 NM_TTL（30 秒）：同时进来的请求共用一次读取，30 秒内的请求不再读 KV、不再解析。
   代价：刚注册的名字最多再晚 30 秒被认出来（提示里本来就写「刚注册的等 2 分钟再试」）。读出来的数组只读、不许改（heldNames 自己拷一份再排序）。
   读不到（空的）不留，下一个请求重读。 */
let NM_SNAP = null; // { at: 读完的时间, v: { snap, xsnap } }——只放已经读完的；不共用「正在读」的那一次（发起它的请求一断，等它的请求会全卡死）
const NM_TTL = 30e3;
/* 第三版（同一晚）：KV 里那两份大的，香港机房读起来还是慢（经香港查资格 2～28 秒、时不时超时）。
   name-logs 接口现在会在本机房留一份「垫底的」（它自己在后台往前补，见 functions/api/name-logs.js）。这里先拿机房里那份（读它很快），
   NM_COLO_MAX 毫秒以内补过的才用；没有、或者太旧，才退回去读 KV。
   nmPokes(origin)：两条「提醒 name-logs 往前补」的网址（带 poke=1，只回一个 ok，不回 7MB 正文）；查资格的接口每次顺手在后台叫一下，保证机房里那份一直是新的。 */
const NM_COLO_MAX = 150e3;
const nmLogUrl = (t) => "https://ailgns.dev/api/name-logs?a=" + NAMES.ailgns + "&t=" + t;
export const nmPokes = (origin) => [T_REG, T_XFER].map((t) => origin + "/api/name-logs?a=" + NAMES.ailgns + "&t=" + t + "&poke=1");
async function nmColo(t, now) {
  try {
    if (typeof caches === "undefined" || !caches.default) return null;
    const hit = await caches.default.match(new Request(nmLogUrl(t) + "&_keep=1"));
    if (!hit) return null;
    const j = await hit.json();
    return j && Array.isArray(j.l) && j.l.length && j.at && now - j.at < NM_COLO_MAX ? j : null;
  } catch (e) { return null; }
}
export async function nmSnaps(kv, now = Date.now()) {
  if (NM_SNAP && now - NM_SNAP.at < NM_TTL) return NM_SNAP.v;
  const snap = (await nmColo(T_REG, now)) || (await kv.get("nmlogs:" + NAMES.ailgns + ":" + T_REG.slice(2, 10), "json"));
  const xsnap = (await nmColo(T_XFER, now)) || (await kv.get("nmlogs:" + NAMES.ailgns + ":" + T_XFER.slice(2, 10), "json"));
  const v = { snap: snap || { l: [] }, xsnap: xsnap || { l: [] } };
  if (snap && snap.l && xsnap && xsnap.l) NM_SNAP = { at: Date.now(), v }; // 读不到（空的）不留，下一个请求重读
  return v;
}
export async function eligibility(kv, a, tm) { // tm：传一个空对象进来就把每一步花了多少毫秒记进去（接口带 dbg=1 时用，查慢在哪一步）
  const T0 = Date.now(), mark = (k) => { if (tm) tm[k] = Date.now() - T0; };
  const [name, { snap, xsnap }] = await Promise.all([primaryName(a).then((x) => { mark("name"); return x; }), nmSnaps(kv).then((x) => { mark("snaps"); return x; })]); // 注册记录快照（算创世编号、注册过几个普通域名）+ 转账记录快照（算现在持有哪些名字）；30 秒内共用一份，见 nmSnaps
  const [gno, tot] = await Promise.all([name ? genesisNo(kv, name.split(".")[0], snap, xsnap) : 0, loadTotal(kv)]);
  mark("gno_total");
  let reg = 0, sp = null; try { sp = plainRegsSplit(snap.l, a, TAG_BLOCK); reg = sp.pre + sp.post.length; } catch (e) { reg = 0; sp = null; }
  const vol = Math.round(((tot[a] && tot[a][0]) || 0) * 100) / 100;
  const key = name || a, cm = (await kv.get("or:cool", "json")) || {}, cool = [cm[key] || "", cm[a] || ""].sort().pop(), round = openRound(); // 名字和钱包都查：中过奖的名字、中过奖的钱包都不能再参加
  const coolOn = cool >= round; // cool = 暂停到哪一轮（含）
  // 持有几枚：快照或区块读不到时 hold 留空，退回老办法（主名字是创世名就算），绝不因为读不到把原来能玩的人挡在外面
  let hold = null, oldBlk = 0;
  const qOn = quotaOn(round);
  if (qOn) { try { oldBlk = await oldBlockOf(kv); } catch (e) { oldBlk = 0; } }
  try { if (xsnap.l.length && snap.l.length) hold = countHeld(heldNames(xsnap.l, snap.l, a), await openBlockOf(kv, round), (nm) => (cm[nm] || "") >= round, oldBlk); } catch (e) { hold = null; }
  const gh = hold ? hold.gh : gno > 0 ? 1 : 0, ph = hold ? hold.ph : 0;
  mark("hold");
  const base = { name, gno, vol, reg, gh, ph, ghWait: hold ? hold.ghWait : 0, phWait: hold ? hold.phWait : 0, pb: hold ? hold.pb : 0, key, cool: coolOn ? cool : "" };
  if (!qOn) {
    // 站长 2026-11-21 上线当晚再补一条：「现在也要设置主域名，所有都要设置主域名才能玩」→ 三条路都一样，先得有 .ailgns 主名字（name 非空），再满足其一
    const pass0 = gno > 0 || gh > 0 || vol >= OTC_MIN || ph >= PLAIN_MIN;
    return { ...base, pass: pass0, ok: !!name && pass0 && !coolOn, q: null };
  }
  // 🎫 2026-11-30 新规则（见 QUOTA_FROM）：永久参加的不读、不扣次数；其余按「自己注册过几个普通域名 × 5」
  const gen = gno > 0 || gh > 0, old = hold ? hold.old : 0;
  // 🏷 TAG_BLOCK 起注册的：只数从每日预言家入口注册的（交易带记号）。永久参加的人不用数
  let tg = { n: 0, o: 0, pend: 0 };
  if (!(gen || old >= PLAIN_MIN) && sp && sp.post.length) { try { tg = await tagRegs(kv, a, sp.post); } catch (e) { tg = { n: 0, o: 0, pend: sp.post.length }; } mark("tag"); }
  const regs = sp ? sp.pre + tg.n : reg;
  const q = quotaOf({ gen, old, vol, regs, used: gen || old >= PLAIN_MIN ? 0 : await quotaUsed(kv, a) });
  q.other = tg.o; q.pend = tg.pend; // other = 开闸后注册、但不是从每日入口注册的（不给次数）；pend = 刚注册、还在核对的
  const pass = !!q.perm || regs > 0; // 注册过就算「参加的人」；这一刻还能不能再填，看 q.left（次数用完也要让他看得到自己这一轮填过的）
  return { ...base, pass, ok: !!name && pass && !coolOn, q };
}
// 预测次数：按主名字的档位（和注册价一样：英文 3 位 640、4 位 160、中文 2 字 50、其他 5 DAI/年）+ 当天 OTC 成交满 50 DAI 再加 1
export function tierOf(name) {
  const label = name.split(".")[0], n = Array.from(label).length, cn = /[一-鿿]/.test(label);
  if (cn) return n === 2 ? { n: 2, label: "中文 2 字" } : { n: 1, label: "普通" };
  return n === 3 ? { n: 5, label: "3 位" } : n === 4 ? { n: 3, label: "4 位" } : { n: 1, label: "普通" };
}
export async function otcBonus(kv, a, day) {
  const from = Date.parse(day + "T00:00:00+08:00") / 1000, list = (await kv.get("tr:" + a, "json")) || [];
  return list.some((r) => r.t >= from && r.t < from + 86400 && r.dai >= 50) ? 1 : 0;
}

async function listKeys(kv, prefix) {
  const out = [];
  let cursor;
  do { const p = await kv.list({ prefix, cursor }); out.push(...p.keys.map((k) => k.name)); cursor = p.list_complete ? null : p.cursor; } while (cursor);
  return out;
}
async function rawGuesses(kv, day) { // 这一天的预测原样逐条读出来（每人一条 or:g:<日期>:<名字>），按 key 排序
  const keys = await listKeys(kv, "or:g:" + day + ":");
  return (await Promise.all(keys.map((k) => kv.get(k, "json")))).filter(Boolean);
}
export async function guessesOf(kv, day) {
  return (await rawGuesses(kv, day)).map((g) => normG(g, day));
}
/* 💰 省 KV 读取（站长 2026-11-27：Cloudflare 账单 93% 是 KV 读取，一天约 600 万次——大头是每日预言家页面每次重算都把整轮预测一条一条读）。
   下面两个只给「页面显示」用；开奖 settle、上链存证核对、提醒照旧用 guessesOf 逐条读原始记录，不走这里。 */
export const SEAL_LAG = 15 * 60e3, LIVE_TTL = 120e3;
// 封卷满 15 分钟的那一天：预测不会再变了（只有当轮开放时能提交，见 functions/api/oracle.js 的 POST），打包成一条 or:gl:<日期>，以后读 1 次就够（原来 500 多次）
export async function sealedGuesses(kv, day, now = Date.now()) {
  if (now < cutoffAt(day) + SEAL_LAG) return guessesOf(kv, day);
  const pk = await kv.get("or:gl:" + day, "json");
  if (pk && Array.isArray(pk.raw)) return pk.raw.map((g) => normG(g, day));
  const raw = await rawGuesses(kv, day);
  await kv.put("or:gl:" + day, JSON.stringify({ at: now, n: raw.length, raw }), { expirationTtl: 400 * 86400 }).catch(() => {});
  return raw.map((g) => normG(g, day));
}
// 🙋 公开名单是快照：带钱包来看的人，把他自己（最新的那条）补进名单、重算人数，免得刚交完在名单里找不到自己。只改这次返回的数据，不写 KV
export function mergeMe(out, mine, day) {
  if (!out || !mine || !Array.isArray(mine.ps) || !mine.ps.length) return null;
  const me1 = { name: mine.name, ps: mine.ps.map((x) => fmtP(x[0], day)), tx: mine.tx || "" }, pl = Array.isArray(out.players) ? out.players : [];
  const i = pl.findIndex((x) => x.name === me1.name);
  if (i >= 0) pl[i] = me1; else pl.push(me1);
  out.players = pl; out.count = { n: pl.length, guesses: pl.reduce((t, x) => t + x.ps.length, 0) };
  return me1.name;
}
// 正在进行的这一轮：整轮快照 or:gs:<日期>，2 分钟整体重读一次。别人新交的预测最晚约 2 分钟出现在公开名单里；交的人自己马上能看到（GET 带 ?a= 时把自己补进名单）
export async function liveGuesses(kv, day, now = Date.now()) {
  const s = await kv.get("or:gs:" + day, "json");
  if (s && Array.isArray(s.raw) && s.at <= now && now - s.at < LIVE_TTL) return s.raw.map((g) => normG(g, day));
  const raw = await rawGuesses(kv, day);
  await kv.put("or:gs:" + day, JSON.stringify({ at: now, raw }), { expirationTtl: 3 * 86400 }).catch(() => {});
  return raw.map((g) => normG(g, day));
}
// 这一轮的奖金：前一天的域名收入 × 20%（日报统计里的数，站长自己付的不算）
export async function allotOf(kv, day) {
  const d = await kv.get("st:d:" + prevDay(day), "json");
  const rev = (d && d.nm && d.nm.dai) || 0, fast = (d && d.nm && d.nm.fast) || 0; // fast = 极速预言家的票款（90% 进极速池），不进每日奖池
  const lg = (d && d.nm && d.nm.lg) || 0; // lg = 客户用 LGNS 付的域名费（站长 2026-11-14：不进每日奖池，站长手动加；从这天起才开始单独记，之前的天没有这个数 = 0）
  return { rev, fast, lg, allot: Math.floor(Math.max(0, rev - fast - lg) * SHARE * 100) / 100 };
}
const cents = (x) => Math.floor(x * 100) / 100;

// 超级大奖池现在有多少：开过奖就用记录的数；第一期开奖前 = 开局奖池（11 月 4 日收入 × 20%，日报统计实时更新）
export async function poolNow(kv) {
  const p = await kv.get("or:pool", "json");
  if (p) return p.pool || 0;
  const d = await kv.get("st:d:" + SEED_DAY, "json");
  return Math.floor(((d && d.nm && d.nm.dai) || 0) * SHARE * 100) / 100;
}
// 开奖：晚上 10 点以后第一次调用时算，算过就直接返回
// 奖金池里实际留出的钱（DAI + AiLGNS 按现价，发奖程序的公开记账）：页面显示和发奖都以它为准，有多少发多少，不夸大
// 奖池钱包（2026-11-05 起，只放奖池的钱，链上公开可查）：DAI 累计满 100 由 keeper 在 OTC 买成 AiLGNS，奖金只发 AiLGNS
export const POOL = "0xd69fd045e23c8a45c6b3f6b9a4ef66592d51dba4";
const DAI_T = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", AIL_T = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
const OTC_T = "0x4e730be6d46be71223ded5a32dc45799f6d4bc15";
// 奖池挂在 OTC 买单里的 DAI（2026-11-07 起奖池换币改成挂买单，钱在托管合约里，也是奖池的钱）：最近 1000 张单里 maker = 奖池、买币、还开着的 giveLeft 之和
export async function poolEscrow(strict = false, blockTag = "latest", blockTs = 0) {
  try {
    const rawN = await rpc("eth_call", [{ to: OTC_T, data: "0x35daa731" }, blockTag]);
    if (strict && (typeof rawN !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(rawN))) throw new Error("escrow_count_invalid");
    const n = Number(BigInt(rawN)), from = Math.max(0, n - 1000), want = n - from;
    if (strict && (!Number.isSafeInteger(n) || n < 0)) throw new Error("escrow_count_nan");
    const rawH = await rpc("eth_call", [{ to: OTC_T, data: "0x8f72fc77" + from.toString(16).padStart(64, "0") + want.toString(16).padStart(64, "0") }, blockTag]);
    if (strict && (typeof rawH !== "string" || !/^0x[0-9a-fA-F]+$/.test(rawH) || rawH.length < 130)) throw new Error("escrow_abi_invalid");
    const h = rawH.slice(2);
    const w = [], off = parseInt(h.slice(0, 64), 16), cnt = parseInt(h.slice(64, 128), 16), now = blockTs > 0 ? blockTs : Math.floor(Date.now() / 1000);
    if (strict && (off !== 32 || !Number.isSafeInteger(cnt) || cnt !== want || h.length < 128 + cnt * 448)) throw new Error("escrow_abi_truncated");
    for (let i = 0; i < cnt; i++) w.push(h.slice(128 + i * 448, 128 + (i + 1) * 448));
    let sum = 0n;
    for (const o of w) {
      const maker = ("0x" + o.slice(24, 64)).toLowerCase(), sell = o.slice(64, 128).endsWith("1"), open = o.slice(128, 192).endsWith("1"), exp = parseInt(o.slice(192, 256), 16);
      if (maker === POOL && !sell && open && exp > now) sum += BigInt("0x" + o.slice(384, 448));
    }
    return Number(sum / 10n ** 12n) / 1e6;
  } catch (e) { if (strict) throw e; return 0; }
}
export async function poolFunds(strict = false, blockTag = "latest", blockTs = 0) {
  const q = (t) => rpc("eth_call", [{ to: t, data: "0x70a08231" + POOL.slice(2).padStart(64, "0") }, blockTag]).then((r) => {
    if (strict && (typeof r !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(r))) throw new Error("bal_invalid");
    return Number(BigInt(r) / 10n ** 12n) / 1e6;
  });
  const [dai, ail, esc] = await Promise.all([q(DAI_T), q(AIL_T), poolEscrow(strict, blockTag, blockTs)]);
  return { dai: Math.round((dai + esc) * 1e6) / 1e6, ail, escrow: esc };
}
/* 奖池钱包里实际有多少钱（折成 DAI）。px = 把里面的 AiLGNS 按什么价折：给了就用它（开奖时传 OTC 预言机价），不给才用 DEX 现价。
   站长 2026-11-14 晚：「钱包钱不够却要显示？不是让你按实际收入来吗」——以前这里按 DEX 价估钱包里的 AiLGNS，发奖却按 OTC 预言机价折回 AiLGNS；
   OTC 价比 DEX 价低的那天（11-14：834 对 854.7），算出来要发的 AiLGNS 就比钱包里的多（差 0.19 枚）。估值和折算必须用同一个价。 */
export async function heldNow(px, strict = false, blockTag = "latest", blockTs = 0) {
  const [f, dex] = await Promise.all([poolFunds(strict, blockTag, blockTs), px > 0 ? null : priceMilli()]);
  return Math.floor((f.dai + f.ail * (px > 0 ? px : dex.raw)) * 100) / 100;
}
// 🛡️ 发奖记录裁剪保护：永久保留全部未支付/待烧名/待审核的非终态发奖单，仅对已完结（paid / forfeit）历史做容量上限裁剪
export function trimPays(list, max = 500) {
  const arr = Array.isArray(list) ? list : [];
  const active = arr.filter((x) => x && !x.tx && !x.forfeit && payState(x) !== "forfeit");
  const done = arr.filter((x) => x && (x.tx || x.forfeit || payState(x) === "forfeit"));
  const left = max - active.length;
  const keep = new Set([...active, ...(left > 0 ? done.slice(-left) : [])]);
  return arr.filter((x) => keep.has(x));
}
// 本周期贡献榜：从 from 到 to（北京日，含）每个地址付的 OTC 手续费合计，降序
// 合约地址不参与贡献榜：批量扫单合约 0x6ec4（手续费其实是扫单的人付的，新成交已按交易发起人记）、自动撮合 0xdcc5（我们自己的机器人）、回购合约
export const NOT_PLAYER = { "0x6ec474047a6c12d0cab53855a990c1c8b3996c20": 1, "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e": 1, "0x3ec3bc5683e3a3092264f543c98184832e015501": 1, "0xdcc5354175d60ffc8364e71e792fcd66366f00fe": 1, "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3": 1, "0xf0bbdc646977dbfef6d693227b7893283eba820d": 1, "0x7f2bcee23a684600da73b668cfaa7c0efe01a25b": 1 };
export async function feeBoard(kv, from, to) {
  const sum = {};
  let cursor;
  do {
    const r = await kv.list({ prefix: "or:fee:", cursor });
    for (const k of r.keys) {
      const d = k.name.slice(7, 17);
      if (d < from || d > to) continue;
      const f = (await kv.get(k.name, "json")) || {};
      for (const a in f) { if (!/^0x[0-9a-f]{40}$/.test(a) || NOT_PLAYER[a]) continue; sum[a] = Math.round(((sum[a] || 0) + Number(f[a] || 0)) * 100) / 100; }
    }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return Object.entries(sum).map(([a, fee]) => ({ a, fee })).sort((x, y) => y.fee - x.fee);
}
export const weekStart = (day) => { const d = new Date(day + "T00:00:00Z"), back = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - back); const m = d.toISOString().slice(0, 10); return m < CYC0 ? CYC0 : m; }; // 本周周一（北京日期）；第一周从 11-05 起
export const isWeekEnd = (day) => new Date(day + "T00:00:00Z").getUTCDay() === 0; // 周日结算
export async function cycleStart(kv, day) { return weekStart(day || bjDay(Date.now())); }
// 贡献榜：只算认证商家以上；按手续费占比分 kingTotal，每人封顶 KING_CAP × 自己的手续费
export async function kingsOf(kv, from, to, kingTotal, fb0) {
  const fb = fb0 || await feeBoard(kv, from, to), top = [];
  // 站长 2026-11-08 定：必须绑定域名（设了主名字）才进贡献王榜，没绑的跳过、名额顺延
  for (const x of fb) { const c = await credOf(kv, x.a); if (c.lv < KING_MIN_LV) continue; const nm = await showName(kv, x.a); if (nm.indexOf("…") >= 0) continue; top.push({ a: x.a, fee: x.fee, lv: c.lv }); if (top.length >= KING_TOP) break; }
  const sum = top.reduce((t, x) => t + x.fee, 0);
  for (const x of top) { x.share = sum ? x.fee / sum : 0; }
  // 连庄降一级（站长 2026-11-08 定）：上周第一名本周最多算第二：占比压到第二名的水平，多出来的给新第一；榜单位置也换
  const lastTop = (((await kv.get("or:kingbadge", "json")) || {}).a || [])[0];
  if (top.length > 1 && lastTop && top[0].a === lastTop) {
    const d = top[0].share - top[1].share;
    if (d > 0) { top[0].share -= d; top[1].share += d; }
    top[0].demoted = true; [top[0], top[1]] = [top[1], top[0]];
  }
  for (const x of top) { x.amt = cents(Math.min(kingTotal * x.share, x.fee * KING_CAP)); x.name = await showName(kv, x.a); }
  return { top, n: fb.length, sum, eligible: top.length };
}
// 地址的显示名：主名字，没有就缩写（缓存 1 小时）
export async function showName(kv, a) {
  const k = "or:nm:" + a, c = await kv.get(k);
  if (c !== null) return c;
  let n = ""; try { n = await primaryName(a); } catch (e) { n = ""; }
  if (!n) n = a.slice(0, 6) + "…" + a.slice(-4);
  await kv.put(k, n, { expirationTtl: 3600 });
  return n;
}
/* 🩹 结算重复跑也要得出同一批中奖人（2026-11-24 修）。
   11-23 那一期，两个请求几乎同时结算：第一个先算出真正最近的三位、记下「每日奖冷却到 11-30」，第二个读到这份冷却，把这三位当成「冷却中」跳过，
   结果发给了第 4～6 近的人，还把第一个的结果盖掉了（数据库不保证「刚写的马上读得到」，开头那句「算过了就不再算」拦不住）。
   所以：这一天自己记下的冷却不拦这一天的结算——每日奖冷却的值正好是「这一天 + DAILY_COOL_DAYS」的就是自己记的；永久停用的在同一份表里多记一个「@名字 = 哪天记的」。 */
export const dcoolSkip = (dcool, key, day) => { const v = (dcool && dcool[key]) || ""; return v >= day && v !== addDay(day, DAILY_COOL_DAYS); };
export const coolSkip = (cool, key, day) => { const v = (cool && cool[key]) || ""; return v >= day && cool["@" + key] !== day; };
export async function settle(kv, day, now = Date.now()) {
  if (day < FIRST_DAY) return null;
  const done = await kv.get("or:res:" + day, "json");
  if (done) return done;
  // 🛡️ 不可变结算快照：若上次落盘中途失败，严格回放同一份快照（固定获奖人、奖金、池子前后余额与区块），绝不重算导致金额不一致或 poolAfter 重复叠加
  const draftKey = "or:draft:" + day;
  let res = await kv.get(draftKey, "json");
  if (!res) {
    const t0 = drawStart(day) / 1000, t1 = t0 + 3600;
    if (now / 1000 < t1 + 30) return null;
    const latest = await blk("latest");
    if (latest.t < t1 + 5) return null;
    const b0 = await blockAt(t0, latest), b1 = await blockAt(t1, latest), end = await blk(b1);
    // 开奖区块 = 开奖窗口里的随机一块，由 22:00 那一块的哈希决定（开奖前谁都不知道）
    const pick = b0 + Number(BigInt(end.h) % BigInt(Math.max(1, b1 - b0))), pb = await blk(pick), px = await priceMilli(pick, scOf(day));
    const cool0 = (await kv.get("or:cool", "json")) || {}, ck0 = (w) => (w.name && w.name.indexOf("…") < 0 ? w.name : w.a);
    const all = (await guessesOf(kv, day)).filter((g) => !SKIP.has(g.a) && !coolSkip(cool0, ck0(g), day) && !coolSkip(cool0, g.a, day)); // 冷却中的（开奖前抢先提交的）不算
    const { rev, allot } = await allotOf(kv, day);
    const poolRaw = await kv.get("or:pool", "json");
    const poolBefore = poolRaw && poolRaw.day === day && poolRaw.before != null ? Number(poolRaw.before) : await poolNow(kv);
    let best = null;
    const exact = [];
    for (const g of all) for (const [p, t] of g.ps) {
      const diff = Math.abs(p - px.m);
      if (!best || diff < best.diff || (diff === best.diff && t < best.t)) best = { a: g.a, name: g.name, p, t, diff };
      if (diff === 0 && !exact.some((x) => x.name === g.name)) exact.push({ a: g.a, name: g.name, p, t });
    }
    let second = null;
    if (best) for (const g of all) if (g.name !== best.name) for (const [p, t] of g.ps) {
      const diff = Math.abs(p - px.m);
      if (!second || diff < second.diff || (diff === second.diff && t < second.t)) second = { a: g.a, name: g.name, p, t, diff };
    }
    best = null; second = null;
    if (exact.length && !dailyOn(day) && !jackpotOnly(day)) {
      const exN = new Set(exact.map((x) => x.name)), near = (skip) => {
        let r = null;
        for (const g of all) if (!exN.has(g.name) && g.name !== skip) for (const [p, t] of g.ps) {
          const diff = Math.abs(p - px.m);
          if (!r || diff < r.diff || (diff === r.diff && t < r.t)) r = { a: g.a, name: g.name, p, t, diff };
        }
        return r;
      };
      best = near(null); second = best ? near(best.name) : null;
    }
    let daily = [], dailyPaid = 0;
    if (dailyOn(day)) {
      const dcool0 = (await kv.get("or:dcool", "json")) || {};
      const exN = new Set(exact.map((x) => x.name)), exA = new Set(exact.map((x) => x.a)), cand = [];
      for (const g of all) {
        if (exN.has(g.name) || exA.has(g.a) || dcoolSkip(dcool0, ck0(g), day) || dcoolSkip(dcool0, g.a, day)) continue;
        let b = null;
        for (const [p, t] of g.ps) { const diff = Math.abs(p - px.m); if (!b || diff < b.diff || (diff === b.diff && t < b.t)) b = { a: g.a, name: g.name, p, t, diff }; }
        if (b) cand.push(b);
      }
      cand.sort((x, y) => x.diff - y.diff || x.t - y.t);
      for (const c of cand) { if (daily.some((x) => x.a === c.a || x.name === c.name)) continue; daily.push(c); if (daily.length >= DAILY_TOP) break; }
    }
    let pxOtc = px.raw; try { pxOtc = (await otcHi(kv)).px || px.raw; } catch (e) { /* 读不到就按 DEX 价 */ }
    // 🛡️ 先读未付负债 or:pay，再取最新已确认块（latest - 2）作为 balTag 原子读取余额与托管单（带同块时间戳）：即使发奖机器人在窗口内转账，也严格偏保守绝不超额分配
    const owedAll = cents(((await kv.get("or:pay", "json")) || []).filter((x) => x.day !== day && !x.tx && !x.forfeit && payState(x) !== "forfeit").reduce((t, x) => t + (x.ail > 0 ? x.ail * pxOtc : (x.amt || 0)), 0));
    const latestBal = await blk("latest");
    const balN = Number.isSafeInteger(latestBal.n) && latestBal.n > 2 ? latestBal.n - 2 : latestBal.n;
    const balBlk = balN === latestBal.n ? latestBal : await blk(balN);
    const balTag = "0x" + balBlk.n.toString(16);
    const heldAll = await heldNow(pxOtc, true, balTag, balBlk.t); // 严格同块原子结算模式：钱包余额、托管买单与过期时间戳均锁定已确认块 balBlk 且校验 ABI 完整性，否则延迟开奖
    const held = Math.max(0, cents(heldAll - owedAll));
    if (dailyOn(day) && daily.length) {
      const eachD = cents(Math.min(DAILY_PRIZE, held / daily.length));
      if (eachD > 0) for (const w of daily) w.amt = eachD; else daily = [];
      dailyPaid = cents(daily.length * eachD);
    }
    const closestAmt = best ? Math.floor(held * CLOSEST * 100) / 100 : 0;
    const secondAmt = second ? Math.floor(held * SECOND * 100) / 100 : 0;
    const poolIn = cents(allot - dailyPaid), pool = cents(poolBefore + poolIn - closestAmt - secondAmt);
    const cyc = weekStart(day);
    let kings = [], kingPaid = 0;
    if (isWeekEnd(day) && !dailyOn(day) && !jackpotOnly(day) && kingOn(day)) {
      const kbud = await kingBudget(kv, cyc, day, held - closestAmt - secondAmt), kb = await kingsOf(kv, cyc, day, kbud.total);
      kings = kb.top.filter((k) => k.amt > 0).map((k) => ({ a: k.a, name: k.name, fee: k.fee, amt: k.amt, share: k.share }));
      kingPaid = cents(kings.reduce((t, k) => t + k.amt, 0));
    }
    const each = exact.length ? cents(Math.max(0, held - closestAmt - secondAmt - kingPaid - dailyPaid) / exact.length) : 0;
    const toAil = (v) => Math.floor((v / pxOtc) * 1e6) / 1e6;
    if (best) best.ail = toAil(closestAmt);
    if (second) second.ail = toAil(secondAmt);
    for (const k of kings) k.ail = toAil(k.amt);
    for (const w of daily) w.ail = toAil(w.amt);
    const eachAil = toAil(each);
    res = {
      day, b0, b1, block: pick, blockTime: pb.t, endHash: end.h, px: px.m, sc: scOf(day), pxRaw: px.raw, reserves: [px.ail, px.dai],
      n: all.length, guesses: all.reduce((s, g) => s + g.ps.length, 0), rev, allot,
      pxOtc, heldAll, owedAll,
      closest: best ? { a: best.a, name: best.name, p: best.p, diff: best.diff, amt: closestAmt, ail: best.ail } : null,
      second: second ? { a: second.a, name: second.name, p: second.p, diff: second.diff, amt: secondAmt, ail: second.ail } : null,
      jackpot: { winners: exact, each, eachAil, pool: exact.length ? cents(each * exact.length) : Math.max(0, cents(held - closestAmt - secondAmt)) }, poolBefore, poolIn, poolAfter: exact.length ? 0 : pool, at: now,
      kings, cyc, kingPaid, kingRule: isWeekEnd(day) && !dailyOn(day) && !jackpotOnly(day) && kingOn(day) ? await kingBudget(kv, cyc, day, held - closestAmt - secondAmt) : null,
      daily: daily.map((w) => ({ a: w.a, name: w.name, p: w.p, diff: w.diff, amt: w.amt, ail: w.ail })), dailyPaid, dailyRule: dailyOn(day) ? { prize: DAILY_PRIZE, top: DAILY_TOP, cool: DAILY_COOL_DAYS } : null, jackpotOnly: jackpotOnly(day) ? 1 : 0,
    };
    const doneAgain = await kv.get("or:res:" + day, "json");
    if (doneAgain) return doneAgain;
    await kv.put(draftKey, JSON.stringify(res), { expirationTtl: 14 * 86400 }); // 固化不可变快照后再执行任何副作用写入
  }
  const done2 = await kv.get("or:res:" + day, "json");
  if (done2) return done2;
  // 幂等回放不可变快照 res 到发奖单、榜单、冷却与奖池，全部落盘后再写完成标记 or:res:<day>
  const pay = (await kv.get("or:pay", "json")) || [];
  const add = (kind, w, amt, ail) => { const id = day + ":" + kind + ":" + w.name; if (amt > 0 && !pay.some((x) => x.id === id)) { pay.push({ id, day, a: w.a, name: w.name, kind, amt, ail, at: res.at, blk: res.b1 }); return true; } return false; };
  let payAdded = false;
  if (res.closest && add("closest", res.closest, res.closest.amt, res.closest.ail)) payAdded = true;
  if (res.second && add("second", res.second, res.second.amt, res.second.ail)) payAdded = true;
  for (const w of (res.jackpot && res.jackpot.winners) || []) if (add("jackpot", w, res.jackpot.each, res.jackpot.eachAil)) payAdded = true;
  for (const w of res.daily || []) if (add("daily", w, w.amt, w.ail)) payAdded = true;
  for (const w of res.kings || []) if (add("king", w, w.amt, w.ail)) payAdded = true;
  if (payAdded) await kv.put("or:pay", JSON.stringify(trimPays(pay)));
  // 单次原子写入 or:wins（内置 _days 去重表），确保重试时榜单既不漏记也不双计
  const wins = (await kv.get("or:wins", "json")) || {};
  const wDays = wins._days && typeof wins._days === "object" && !Array.isArray(wins._days) ? wins._days : {};
  if (!wDays[day]) {
    let wChg = false;
    if (res.closest && res.closest.amt > 0) { (wins[res.closest.name] = wins[res.closest.name] || [0, 0])[0]++; wChg = true; }
    for (const w of (res.jackpot && res.jackpot.winners) || []) if (res.jackpot.each > 0) { (wins[w.name] = wins[w.name] || [0, 0])[1]++; wChg = true; }
    for (const w of res.daily || []) if (w.amt > 0) { (wins[w.name] = wins[w.name] || [0, 0])[0]++; wChg = true; }
    wDays[day] = 1;
    wins._days = wDays;
    if (wChg) await kv.put("or:wins", JSON.stringify(wins));
  }
  const cool = (await kv.get("or:cool", "json")) || {}, until = COOL_FOREVER, today = bjDay(res.at || now);
  const ck = (w) => (w.name && w.name.indexOf("…") < 0 ? w.name : w.a);
  const ban = (w) => { cool[ck(w)] = until; cool[w.a] = until; cool["@" + ck(w)] = day; cool["@" + w.a] = day; };
  if (res.closest && res.closest.amt > 0) ban(res.closest);
  if (res.second && res.second.amt > 0) ban(res.second);
  if (res.jackpot && res.jackpot.each > 0) for (const w of res.jackpot.winners || []) ban(w);
  for (const k of Object.keys(cool)) if (k[0] === "@" ? cool[k] < day : cool[k] < today) delete cool[k];
  await kv.put("or:cool", JSON.stringify(cool));
  if (res.daily && res.daily.length) {
    const dcool = (await kv.get("or:dcool", "json")) || {}, du = addDay(day, DAILY_COOL_DAYS);
    for (const w of res.daily) { dcool[ck(w)] = du; dcool[w.a] = du; }
    for (const k of Object.keys(dcool)) if (dcool[k] < day) delete dcool[k];
    await kv.put("or:dcool", JSON.stringify(dcool));
  }
  if (res.kings && res.kings.length) await kv.put("or:kingbadge", JSON.stringify({ until: addDay(day, KING_BADGE_DAYS), a: res.kings.map((k) => k.a), day }));
  await kv.put("or:pool", JSON.stringify({ pool: res.poolAfter, before: res.poolBefore, day, cyc: res.cyc }));
  await kv.put("or:last", JSON.stringify(res));
  await kv.put("or:res:" + day, JSON.stringify(res)); // 最终完成标记：确认所有资金与榜单状态落盘后写入
  await kv.delete(draftKey).catch(() => {});
  return res;
}

// 🔥 先烧才发（站长 2026-11-09 定）：BURN_FROM 起开出的奖，中奖钱包要先把 1 枚创世 .ailgns 名转进黑洞地址 DEAD（#/genesis 页有按钮），
// 网站核对链上 Transfer(中奖钱包 → DEAD) 记录后才把这笔奖放进「待发」给机器人；一枚只抵一次（or:burns = { tokenId: payId }）；
// 中奖后 BURN_DAYS 天还没烧 → 标 forfeit（放弃），钱留在奖池（奖池显示的本来就是钱包实际余额，不用再记账）。BURN_FROM 之前的老奖照旧直接发。
export const BURN_FROM = "2026-11-09", BURN_DAYS = 3, DEAD = "0x000000000000000000000000000000000000dead";
/* 🏆 站长 2026-11-23：「大于 100 美金才销毁创世域名，因为创世域名已经铸造完毕，购买价格提高了」，稍后又说「大于 50 dai 吧」→ 周榜的奖（kind "week"）分到超过 WK_BURN_MIN DAI 的才要烧 1 枚创世名；
   50 DAI 及以下的不用烧（改成上传宣传截图，见 lib/weekly.js）。预言家的奖没动。 */
export const WK_BURN_MIN = 50;
/* 🩹 站长 2026-11-24：「规则变来变去，不是客户的问题，先给客户发这一期」→ 周榜第一周（2026-11-16 那一周）啊呆这一笔免销毁，截图他已交、已通过，直接发。
   只免这一笔（按中奖记录的编号认），别的照规则来；以后再有特批就在这里加一行。 */
export const NO_BURN_IDS = new Set(["wk:2026-11-16:0x969d9e06a597d35b3da4f191d67bcb8387f43c6b"]);
export const needBurn = (x) => (NO_BURN_IDS.has(String(x.id || "")) ? false : x.kind === "week" ? Number(x.amt || 0) > WK_BURN_MIN : x.day >= BURN_FROM);
export const payDue = (x) => (x.at || drawStart(x.day) + 3600e3) + BURN_DAYS * 86400e3; // 截止：中奖（揭晓窗口结束）起 3 天
// 🏆 站长 2026-11-10 定：神算子大奖领奖前要「注册并销毁」价值 ≥ 奖金 30% 的 .ailgns 名字（按 5 DAI/个向上取整，任何 .ailgns 名字都算，烧过的永久作废；2026-12-02 起只认开奖后新注册的，见 JP_NEW_FROM）；
//    其余奖项（天眼通 / 地灵通 / 贡献王）仍是烧 1 枚创世名。注册费 2026-11-11 起先按普通注册分（30% 谷歌社交账号钱包、70% 每日奖池）；极速预言家上线再改回 90% 进极速资金池。
export const JP_BURN_FROM = "2026-11-10", JP_RATE = 0.3, NAME_PRICE = 5;
export const needCount = (x) => (x.kind === "jackpot" && x.day >= JP_BURN_FROM ? Math.max(1, Math.ceil(Number(x.amt || 0) * JP_RATE / NAME_PRICE)) : 1);
export const burnedCount = (x) => Number(x.bn || (x.burn ? 1 : 0));
/* 🆕 站长 2026-12-02：「让神算子注册 30% 的域名」。12-01 那一期的中奖人（jimmy5）中奖后一个都没注册：别的钱包把 33 个半个月前注册的旧名字转给他，他烧掉凑数——
   旧规则只数「中奖钱包往黑洞转了几个名字」，不看名字是哪天注册的、谁注册的，注册费一分没多收。
   → JP_NEW_FROM 那一期起开出的大奖：只认「这一期开奖之后（区块号 > 揭晓窗口最后一个区块 b1）、登记在中奖钱包名下新注册」的名字；以前注册的、别人注册了转过来的，烧了也不抵数。
   中奖记录上的 blk = 那一期的 b1（结算时记下）；没有就回头读 or:res:<day>。注册记录第 3 个主题 = 名字注册给谁（链上核过：和铸造的收件人永远一致，机器人代注册的也是客户本人）。
   大奖很小（按 30% 算只要 1 个）时旧规则会变成「烧 1 枚创世名」，创世早就注册完了、不可能「新注册」，所以新规则下大奖一律是任何新注册的名字都算。 */
export const JP_NEW_FROM = "2026-12-02";
export const jpNewOnly = (x) => !!x && x.kind === "jackpot" && String(x.day || "") >= JP_NEW_FROM;
// 注册记录快照 → { 名字编号（0x 开头小写）: [最近一次注册在哪个区块, 注册给谁（0x 开头小写）] }
export function regIndex(rsnap) {
  const o = {};
  for (const l of (rsnap && rsnap.l) || []) {
    if (!l || !l[1] || !l[1][1] || !l[1][2]) continue;
    const id = l[1][1].toLowerCase(), b = Number(l[0]) || 0;
    if (!o[id] || b >= o[id][0]) o[id] = [b, "0x" + l[1][2].slice(26).toLowerCase()];
  }
  return o;
}
// 这枚名字算不算「开奖后新注册」：owners = 允许登记在谁名下（中奖钱包；补认销毁时再加上代烧的那个钱包），blk = 那一期的 b1
export const jpNewOk = (reg, id, owners, blk) => { const r = reg && reg[String(id).toLowerCase()]; return !!(r && blk > 0 && r[0] > blk && (owners || []).some((a) => String(a || "").toLowerCase() === r[1])); };
export async function drawBlk(kv, x) { if (x && Number(x.blk) > 0) return Number(x.blk); try { const r = await kv.get("or:res:" + x.day, "json"); return Number(r && r.b1) || 0; } catch (e) { return 0; } }
// 📣 先宣告再发奖（站长 2026-11-14 定）：SAY_FROM 那一期起开出的奖（含 11-13 那期还没发的大奖），烧完名字以后，中奖人还要到 DeBox 社区发帖宣告自己中奖，
//    把帖子链接交到预言家页；团队在工单后台核对后点「通过」（x.ok），这笔才进「待发」给机器人。目的：让中奖的人站出来，社区看得见是真人，防作弊、防质疑。
//    状态：wait 等烧名字 → say 等中奖人交 DeBox 帖子链接 → review 交了等团队认证 → ready 机器人待发 → paid。已经发出去的不受影响。
export const SAY_FROM = "2026-11-13";
export const needSay = (x) => x.day >= SAY_FROM;
// 2026-12-04 起全部改为人工审核：x.say = { dbx: 本人 DeBox 昵称, inv: 邀请的 3 位好友群昵称, n: 选传截图张数, v: 有视频, url: 老帖子链接, at }
export const sayHas = (x) => !!(x && x.say && (x.say.dbx || x.say.inv || x.say.url || x.say.n > 0 || x.say.v));
// 🤖 历史兼容常量（2026-12-04 起已全部改为人工审核，不再自动放行）
export const AUTO_KIND = "daily", AUTO_MAX = 20;
export const autoOk = (x) => !!x && x.kind === AUTO_KIND && Number(x.amt || 0) > 0 && Number(x.amt) <= AUTO_MAX;
export const sayUrlOk = (u) => /^https:\/\/([a-z0-9-]+\.)*debox\.[a-z]{2,10}\/[^\s<>"']{1,280}$/i.test(String(u || "")); // 只收 DeBox 的 https 链接
export const sayText = (id, url, a) => "AiLGNS 每日预言家 · 领奖宣告\n奖项编号：" + id + "\n我在 DeBox 社区的宣告帖：" + url + "\n地址：" + a; // 中奖钱包签这段话，证明链接是本人交的
export function payState(x) { return x.tx ? "paid" : x.forfeit ? "forfeit" : needBurn(x) && burnedCount(x) < needCount(x) ? "wait" : needSay(x) && !x.ok ? (x.rej ? "bad" : sayHas(x) ? (x.ai && !x.ai.ok && !x.aiRv && !(x.say && x.say.v) ? "bad" : "review") : "say") : "ready"; }
export async function burnCheck(kv, origin, pays, now = Date.now(), key = "or:pay", noSave = false) { /* noSave：名单由调用的人写回（周榜机器人那一轮同一个键只写一次） */ /* key：这份中奖名单存在哪（周榜用 wk:pay）；烧过的名字登记表 or:burns 两边共用，一枚只抵一次 */
  const todo = pays.filter((x) => !x.tx && !x.forfeit && needBurn(x) && burnedCount(x) < needCount(x));
  if (!todo.length) return { pays, changed: false };
  let changed = false, snap = null, gen = null, used = null, reg = null, regTried = false, loaded = false;
  const load = async () => {
    if (loaded) return;
    loaded = true;
    snap = await fetch(origin + "/api/name-logs?a=" + NAMES.ailgns + "&t=" + T_XFER).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    gen = await fetch(origin + "/api/name-genesis").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    used = (await kv.get("or:burns", "json")) || {};
  };
  const dead = "0x" + DEAD.slice(2).padStart(64, "0");
  for (const x of todo) {
    await load();
    const nw = jpNewOnly(x), need = needCount(x), anyName = need > 1 || nw; // 大奖：任何 .ailgns 名字都算；其它奖：要创世名
    let blk0 = 0;
    if (nw) { // 🆕 只认开奖后新注册的：注册记录或开奖区块读不到，这一轮既不数也不作废，下一轮再来
      if (!regTried) { regTried = true; const rs = await fetch(origin + "/api/name-logs?a=" + NAMES.ailgns + "&t=" + T_REG).then((r) => (r.ok ? r.json() : null)).catch(() => null); reg = rs && rs.l ? regIndex(rs) : null; }
      blk0 = await drawBlk(kv, x);
      if (!reg || !blk0) continue;
    }
    if (!(snap && snap.l && gen)) continue; // 🛡️ 数据源暂不可用时不核验、不作废，留待下一轮重试，防止已按时烧名的中奖人被误标 forfeit
    {
      const me = "0x" + String(x.a).slice(2).padStart(64, "0");
      const mine = snap.l.filter((l) => l[1] && l[1][1] && l[1][1].toLowerCase() === me && l[1][2] && l[1][2].toLowerCase() === dead && l[1][3]).sort((p, q) => p[0] - q[0]);
      const genNo = (id) => ((gen.g && gen.g[id.slice(2)]) || (gen.x && gen.x[id.slice(2)]) || 0); // 烧过的编号在 x 里
      let n = burnedCount(x);
      /* 🩹 自己补回丢掉的记账（2026-11-23，工单 #399：龙将军 22:19 烧了创世名，同一会儿又上传了领奖截图）。
         中奖名单 or:pay 有好几处在写（这里记「烧了几个」、上传凭证记「交了截图」）。两边撞在同一刻时，后写的那份会把先写的盖掉：
         这里刚记上的「已烧 1 个」被盖回 0，可是登记表 or:burns 里那枚名字已经写着「抵了这笔奖」，下一轮看到它「用过了」就跳过，这笔奖永远卡在「等烧名字」。
         所以每一轮先数一遍登记表里已经抵给这笔奖的名字：比名单上记的多，就以登记表为准补回来（一枚名字只会登记给一笔奖，不会多算）。 */
      const had = Object.keys(used).filter((k) => used[k] === x.id);
      if (x.id && had.length > n) {
        n = had.length; x.bn = n; changed = true;
        if (!x.burn) { const l0 = mine.find((l) => l[1][3].toLowerCase() === had[0]); x.burn = { id: had[0], no: genNo(had[0]), blk: l0 ? l0[0] : 0, at: now, heal: 1 }; }
      }
      for (const l of mine) {
        if (n >= need) break;
        const id = l[1][3].toLowerCase();
        if (used[id] || (!anyName && !genNo(id))) continue;
        if (nw && !jpNewOk(reg, id, [x.a], blk0)) continue; // 以前注册的 / 别人注册了转过来的：不算
        used[id] = x.id; n++; changed = true; x.bn = n;
        if (!x.burn) x.burn = { id, no: genNo(id), blk: l[0], at: now };
      }
      if (n >= need) continue;
    }
    if (now > payDue(x)) { x.forfeit = now; changed = true; } // 3 天没烧：放弃，钱留池
  }
  if (changed) { if (!noSave) await kv.put(key, JSON.stringify(trimPays(pays))); await kv.put("or:burns", JSON.stringify(used || {})); }
  return { pays, changed };
}

// 🩹 补认销毁（站长 2026-11-20）：中奖人用别的钱包把名字烧了（第一例：0x9165… 中奖，0x362a… 烧的），burnCheck 只认中奖钱包自己烧的，所以一直卡在「等烧名字」。
// 团队核对后在工单后台填「烧名字的那个钱包」，把那一枚记到这笔奖上。只放宽「谁烧的」这一条，其余照旧：
// 名字必须真的进了黑洞、每日奖必须是创世名（大奖任何名字都算）、一枚只抵一次（or:burns）、必须是这一期开奖以后烧的、奖仍然只发到中奖时登记的钱包。
// burnFix 自己不联网（方便单测）：times = { 区块号: 毫秒时间 } 由 burnFixRun 向节点问来；dry = 只看不写。返回 { ok, x, hit:[{ id, no, blk }] } 或 { error }
const pad64 = (a) => "0x" + String(a).slice(2).toLowerCase().padStart(64, "0");
export function burnFixCands(snap, from) {
  const me = pad64(from), dead = pad64(DEAD);
  return ((snap && snap.l) || []).filter((l) => l[1] && l[1][1] && l[1][1].toLowerCase() === me && l[1][2] && l[1][2].toLowerCase() === dead && l[1][3]).sort((p, q) => p[0] - q[0]);
}
export function burnFix(pays, used, snap, gen, payId, from, times, now, dry, reg, blk0) { /* reg / blk0：大奖新规则用（regIndex 的结果、那一期的 b1），burnFixRun 会备好 */
  const x = pays.find((p) => String(p.id) === String(payId || ""));
  if (!x) return { error: "没有这一笔" };
  if (x.tx) return { error: "这笔已经发出去了" };
  if (x.forfeit) return { error: "这笔已经过期作废了" };
  if (!needBurn(x) || burnedCount(x) >= needCount(x)) return { error: "这笔不差销毁，不用补认" };
  if (!/^0x[0-9a-f]{40}$/.test(String(from || "").toLowerCase())) return { error: "钱包地址不对（0x 开头，一共 42 位）" };
  if (String(from).toLowerCase() === String(x.a).toLowerCase()) return { error: "这就是中奖钱包：它自己烧的名字系统会自动认，不用补认" };
  const nw = jpNewOnly(x), need = needCount(x), anyName = need > 1 || nw, t0 = drawStart(x.day);
  if (nw && (!reg || !(blk0 > 0))) return { error: "注册记录暂时读不到，过一会儿再试" };
  const genNo = (id) => ((gen && gen.g && gen.g[id.slice(2)]) || (gen && gen.x && gen.x[id.slice(2)]) || 0);
  const all = burnFixCands(snap, from), hit = [], why = { used: 0, plain: 0, early: 0, notime: 0, old: 0 };
  let n = burnedCount(x);
  for (const l of all) {
    if (n >= need) break;
    const id = l[1][3].toLowerCase(), no = genNo(id), t = times && times[l[0]];
    if (used[id]) { why.used++; continue; }
    if (!anyName && !no) { why.plain++; continue; }
    if (nw && !jpNewOk(reg, id, [x.a, from], blk0)) { why.old++; continue; }
    if (!t) { why.notime++; continue; }
    if (t < t0) { why.early++; continue; }
    hit.push({ id, no, blk: l[0] }); n++;
  }
  if (!hit.length) return { error: !all.length ? "链上没查到这个钱包往黑洞烧过名字（刚烧的要等几分钟记录才同步）" : why.notime ? "暂时问不到那笔销毁的时间，过一会儿再试" : why.old ? "这个钱包烧的名字不是这一期开奖之后新注册的（以前注册的、别人转来的都不算），不能记" : why.early ? "这个钱包烧的名字都是这一期开奖以前烧的，不能算" : why.plain ? "这个钱包烧的不是创世名，这个奖要烧创世名" : "这个钱包烧的名字已经抵过别的奖了" };
  if (!dry) {
    for (const h of hit) used[h.id] = x.id;
    x.bn = n;
    if (!x.burn) x.burn = { id: hit[0].id, no: hit[0].no, blk: hit[0].blk, at: now, fix: 1, by: String(from).toLowerCase() };
    else { x.burn.fix = 1; x.burn.by = String(from).toLowerCase(); }
  }
  return { ok: true, x, hit, n, need };
}
export async function burnFixRun(kv, origin, payId, from, dry, now = Date.now()) {
  const { pays } = await burnCheck(kv, origin, (await kv.get("or:pay", "json")) || [], now);
  const snap = await fetch(origin + "/api/name-logs?a=" + NAMES.ailgns + "&t=" + T_XFER).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const gen = await fetch(origin + "/api/name-genesis").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!snap || !snap.l || !gen) return { error: "链上记录暂时读不到，过一会儿再试" };
  const used = (await kv.get("or:burns", "json")) || {}, times = {};
  for (const l of burnFixCands(snap, from).slice(-30)) { // 一个钱包烧的名字一般就一两枚；最多问 30 个区块的时间
    if (times[l[0]] !== undefined) continue;
    const blk = await rpc("eth_getBlockByNumber", ["0x" + Number(l[0]).toString(16), false]).catch(() => null);
    if (blk && blk.timestamp) times[l[0]] = parseInt(blk.timestamp, 16) * 1000;
  }
  const x0 = pays.find((p) => String(p.id) === String(payId || ""));
  let reg = null, blk0 = 0;
  if (jpNewOnly(x0)) { const rs = await fetch(origin + "/api/name-logs?a=" + NAMES.ailgns + "&t=" + T_REG).then((r) => (r.ok ? r.json() : null)).catch(() => null); reg = rs && rs.l ? regIndex(rs) : null; blk0 = await drawBlk(kv, x0); }
  const r = burnFix(pays, used, snap, gen, payId, from, times, now, dry, reg, blk0);
  if (r.ok && !dry) { await kv.put("or:pay", JSON.stringify(trimPays(pays))); await kv.put("or:burns", JSON.stringify(used)); }
  return r;
}

// 防刷（2026-11-05 站长定）：名字必须在本轮开放前（前一晚 9 点揭晓开始时）就在这个钱包里。
// 刚注册的（从 0x0 转入）不受限；从别的钱包 / 市场转进来的要等到下一轮。看的是网站的链上记录快照（name-logs）。
const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const strArg = (s) => { const h = [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join(""); return "0000000000000000000000000000000000000000000000000000000000000020" + (h.length / 2).toString(16).padStart(64, "0") + h.padEnd(Math.ceil(h.length / 64) * 64, "0"); };
export async function heldSince(origin, a, name, round, kv) { // kv 传了就用 nmSnaps 那份共用的转账快照（不再每次另外下载、解析一遍 6MB）
  const label = name.split(".")[0], tld = name.split(".")[1], c = NAMES[tld];
  if (!c) return { ok: true };
  const id = (await rpc("eth_call", [{ to: c, data: "0x5fd846f2" + strArg(label) }, "latest"])).slice(2, 66).toLowerCase();
  const snap = kv && c === NAMES.ailgns ? (await nmSnaps(kv).catch(() => null) || {}).xsnap : await fetch(origin + "/api/name-logs?a=" + c + "&t=" + T_XFER).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (!snap || !snap.l || !snap.l.length) return { ok: true }; // 快照读不到：不拦（宁可放过，不能误伤）
  const me = "0x" + a.slice(2).padStart(64, "0");
  let last = null;
  for (const l of snap.l) if (l[1][3] && l[1][3].toLowerCase() === "0x" + id && l[1][2].toLowerCase() === me) last = l;
  if (!last) return { ok: true, id, none: true }; // 快照还没收进去（刚注册几分钟）
  if (/^0x0+$/.test(last[1][1])) return { ok: true, mint: true }; // 注册铸造：马上能玩
  const t = (await blk(last[0])).t * 1000, open = cutoffAt(prevDay(round)); // 本轮开放 = 上一轮封卷那一刻
  if (t < open) return { ok: true, at: t };
  return { ok: false, at: t, open };
}

// 奖池预言机（站长 2026-11-05 定）：本站 OTC 市场 24 小时内、单笔 ≥ 10 DAI 的 AiLGNS/DAI 真实成交最高价，且不超过 DEX 现价 +50%（防小单刷价）
// 24 小时没合格成交就用最近一笔合格成交（同样封顶）；一笔都没有才用 DEX 现价
export const ORC_MIN_DAI = 10, ORC_CAP = 1.5;
export async function otcHi(kv) {
  const fl = ((await kv.get("otc:fills:ailgns", "json")) || []).filter((x) => x.px > 0 && x.dai >= ORC_MIN_DAI), now = Date.now() / 1000;
  const dex = (await priceMilli()).raw, cap = Math.round(dex * ORC_CAP * 1000) / 1000, day = fl.filter((x) => x.t >= now - 86400);
  const pick = day.length ? day.reduce((m, x) => (x.px > m.px ? x : m)) : fl[0];
  if (!pick) return { px: dex, at: Date.now(), n: 0, src: "dex", dex, cap };
  const capped = pick.px > cap;
  return { px: capped ? cap : pick.px, raw: pick.px, capped, at: pick.t * 1000, n: day.length, vol: Math.round(day.reduce((t, x) => t + x.dai, 0)), src: day.length ? "otc24" : "otclast", dex, cap };
}
