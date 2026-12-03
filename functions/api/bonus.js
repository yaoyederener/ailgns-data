// 🎁 创世域名分红 · 每日签到（站长 2026-11-21 定的五条：创世域名持有人 / 每日签到 / 奖池累计满 500 DAI 发一次 / 发 AiLGNS / 钱来自普通域名销售收入）
// 这个接口不碰钱：不转账、不读私钥、不调合约。开奖、领奖、发放记账的规矩在 lib/bonusdraw.js（站长 2026-12-01 定「方案 2」）；真正转账的是 monita 的 gen_prize.py。
// 2026-12-01 方案 2：一天的票 = √(签到那一刻的创世域名枚数)，内部按千分之一票的整数记在 metadata.q（老记录没有 q 的，排榜时估、开奖时逐条算准）。
//   GET  ?draw=1&key=BACKUP_KEY → 开奖往前推一步 + 可以发的奖（发奖机器人每 5 分钟叫一次）
//   GET  ?snap=<轮号>           → 那一轮的封榜快照（想自己复算抽签的人用）
//   GET  ?aitest=1&key=…        → 拿一张宣传海报试试看图 AI 通不通（只读；&claude=1 试 Claude 那条线）
//   POST { action: "shots", r, a, imgs } → 中奖人交推广截图（最多 3 张），AI 当场看
//   POST { action: "says" | "view" | "approve", key } → 工单后台：AI 没看过的、人工看截图、通过 / 撤回（工单口令）
//   POST { action: "lock" | "unlock" | "paid", id, key } → 发奖机器人（BACKUP_KEY）
//   GET  ?a=0x…  → { day, round, goal, me: { held, ail, ailNeed, signed, days, tickets }, all: { w, today, t } }
//   GET          → 同上但没有 me
//   GET  ?rank=1 → 签到排行榜（站长 2026-11-21：「弄一个签到排行榜，把签到的创世域名都列出来」）：{ day, round, w, list: [{ a, t 票, n 天, td 今天签了没, gn 现在有几枚创世域名, g: [[创世编号, 名字]…] }] }
//   POST { a, sig } → 用钱包免费签名签到（签名文字见 signText，和 bonus.js 页面里的一字不差）
// 规矩：
//   · 一天 = 北京时间一个自然日；一个钱包一天签一次。
//   · 签到那一刻钱包里有几枚创世域名（挂在市场里的、已销毁的不算），当天就记几票；一枚都没有不能签。
//   · 2026-11-21 加：签到那一刻钱包里还要有至少 1 枚 AiLGNS（AIL_MIN，读链上余额）。
//   · 2026-11-21 夜 站长改门槛（「1. 至少 1 枚 ailgns 2. 至少 1 万 lgns 3. 质押的 lp 也算；有的人用的是小号，我们允许他主钱包签名即可」）：
//       二选一：AiLGNS ≥ 1 枚，或 LGNS ≥ 1 万枚；官方流动性池里质押的 LP（只有 AiLGNS/LGNS 池有质押）按里面实际含的两种币折算、和钱包余额相加。
//       创世域名在小号里的：主钱包签一次名给这个小号「作保」（POST { bind:1, main, sub, ts, sig }，记 KV bn:bm:<主钱包> = { s 小号, t }），
//       小号签到时签名文字里带上主钱包地址（signTextM），门槛按「小号 + 主钱包」合计。一个主钱包同一时间只给一个小号作保，换小号要等 7 天。
//       小号这边不存任何记录：主钱包是谁由小号自己的签到签名说了算，别人没法替它乱绑。
//   · 一轮 = 从上次发放到奖池再满 500 DAI。轮号存在 KV bn:round，发放后才 +1（现在一直是第 1 轮）。
//   · 每个钱包每轮一条 KV：bn:s:<轮号>:<地址> = { d: { 日期: 当天票数 } }；汇总数字放在这条的 metadata 里，列目录就能算总数，不用逐条读。
import { rpcFetch } from "../../lib/rpcfetch.js";
import { isStolen } from "../../lib/stolen.js";
import { recoverAddress } from "../../lib/evmsig.js";
import { banned } from "../../lib/ban.js";
import { RPCS } from "../../lib/teamlib.js";
import { pushInbox } from "../../lib/inbox.js";
import { clientIp, fromHK } from "../../lib/clientip.js";
import { sqM, qOfRec, qOfMeta, tk, drawTick, drawView, snapView, wKey, wPut, pid, pidOf, pubW, judge, tellOk, tellDrop, tellHold, toOwner, aiReview, hex256, wRows, MAX_IMG, IMG_MAX, GRACE, LOCK_WAIT, admGet, admPut, admAll, admPeek, admNow, wPeek, effSt } from "../../lib/bonusdraw.js";

export const GOAL = 500;
// 站长 2026-11-21：「上级要求，域名分红，需要持有一枚 ailgns」→ 签到那一刻要有至少 1 枚 AiLGNS。
// 站长 2026-11-21 夜放宽：AiLGNS ≥ 1 枚 或 LGNS ≥ 1 万枚，二选一；质押在官方流动性池里的 LP 也算；小号可以让主钱包作保（见上面的规矩）。
// 只是门槛：够了就行，多了不加票。挂在 OTC 卖单里、押在借贷里的不算。读不到时不放行也不当成 0，让客户稍后再点。之前已经签过的票照旧保留。
export const AIL_MIN = 1, LGNS_MIN = 10000;
const AIL = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
// 官方 LP 质押（awakehelix.io 流动性页）：只有 AiLGNS/LGNS 这个池有质押，LP 押在 GAUGE_LP_MANAGER 里，每个人押了多少读 lpOf(池子, 钱包)（2026-11-21 链上核过）
const LP_PAIR = "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", LP_MGR = "0x5ddc8a13eabda89593beb885ab8b2afda26a3587";
// 官方质押里的 LGNS 也算（站长 2026-11-25「算吧」：客户质押了 1 万多枚 LGNS，钱包里是空的，签不了到）。
// 官方一共六个质押合约，各自记自己的账，每个都用 getDepositorBalance(钱包) 读这个人押着多少 LGNS（9 位小数）。2026-11-25 用真实钱包逐个核过，六个都读得出。
// gLGNS、ILO 共建、IDO 认购不在这里面，不算。
const STK = ["0x88ea98af226cd4402a3873400308a4d78784ece6", "0x04ed22c6d1d020a9b5e032e93d79ab28293ef72f", "0xf7788f5a5cbbafac4120c63c79dcd9f1931c7824",
  "0x5584cdeb1369673c91c6ad7ebea0ce7cb630ce60", "0x1e5feec473f7f445fc7f5feec0beabb2270b0b4e", "0xf190ab12b73bfe1b626379af96e8f1859ec91f20"]; // 360 天 / 600 天 / 即时 / 折扣 / 活跃积分 / 债券
const PER = 3 + STK.length; // 每个钱包问几次：balanceOf ×2、lpOf、六个质押
const isAddr = (x) => /^0x[0-9a-f]{40}$/.test(x);
const p64 = (a) => a.slice(2).padStart(64, "0");
// 纯计算：balanceOf 的返回值（18 位小数）→ 枚数，保留 6 位小数（往下取，不四舍五入，0.9999999 不能算成 1）
export function ailNum(hex) { return Number(BigInt(hex) / 10n ** 12n) / 1e6; }
// 纯计算，下面都用「百万分之一枚」的整数来加，免得 0.3 + 0.7 加出 0.9999999 过不了门槛
export const ailMicro = (hex) => Number(BigInt(hex) / 10n ** 12n); // AiLGNS 18 位小数
export const lgnsMicro = (hex) => Number(BigInt(hex) / 1000n); // LGNS 9 位小数
// 纯计算：押着的 LP 份额 → 里面含多少 AiLGNS、多少 LGNS（各自往下取）。res = getReserves 返回值，t0 = token0 返回值
export function lpMicro(lpHex, supHex, res, t0) {
  const lp = BigInt(lpHex), sup = BigInt(supHex);
  if (lp <= 0n || sup <= 0n) return { ail: 0, lgns: 0 };
  const r0 = BigInt("0x" + res.slice(2, 66)), r1 = BigInt("0x" + res.slice(66, 130)), ailFirst = "0x" + t0.slice(26).toLowerCase() === AIL;
  return { ail: Number((ailFirst ? r0 : r1) * lp / sup / 10n ** 12n), lgns: Number((ailFirst ? r1 : r0) * lp / sup / 1000n) };
}
// 纯计算：一批 eth_call 的结果 → 这几个钱包合计的持仓 { ail, lgns }（枚）。r 的顺序见 holdOf
export function holdSum(r, n) {
  let ail = 0, lgns = 0;
  for (let i = 0; i < n; i++) {
    const o = 3 + i * PER, lp = lpMicro(r[o + 2], r[2], r[1], r[0]);
    ail += ailMicro(r[o]) + lp.ail; lgns += lgnsMicro(r[o + 1]) + lp.lgns;
    for (let k = 0; k < STK.length; k++) lgns += lgnsMicro(r[o + 3 + k]); // 官方质押里的 LGNS
  }
  return { ail: ail / 1e6, lgns: lgns / 1e6 };
}
export const holdOk = (h) => !!h && (h.ail >= AIL_MIN || h.lgns >= LGNS_MIN);
// 读这几个钱包的持仓（钱包里的 AiLGNS、LGNS + 押在官方池里的 LP 折算）。一次批量请求；读不到返回 null（绝不当成 0）
async function holdOf(addrs) {
  const calls = [[LP_PAIR, "0x0dfe1681"], [LP_PAIR, "0x0902f1ac"], [LP_PAIR, "0x18160ddd"]]; // token0 / getReserves / totalSupply
  addrs.forEach((a) => { calls.push([AIL, "0x70a08231" + p64(a)], [LGNS, "0x70a08231" + p64(a)], [LP_MGR, "0x963fdeb3" + p64(LP_PAIR) + p64(a)]); STK.forEach((c) => calls.push([c, "0xb79215d6" + p64(a)])); }); // balanceOf ×2、lpOf(池子, 钱包)、六个质押的 getDepositorBalance(钱包)
  const body = JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: c[0], data: c[1] }, "latest"] })));
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const j = await rpcFetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body }).then((x) => x.json());
      if (!Array.isArray(j) || j.length !== calls.length) continue;
      const r = []; let bad = false;
      j.forEach((x) => { if (x && typeof x.result === "string" && /^0x[0-9a-f]+$/i.test(x.result) && x.result.length >= 66) r[x.id] = x.result; else bad = true; });
      if (bad || r.filter(Boolean).length !== calls.length || r[1].length < 130) continue;
      return holdSum(r, addrs.length);
    } catch (e) { /* 换下一个节点 */ }
  }
  return null; // 读不到
}
// 主钱包作保：一个主钱包同一时间只给一个小号作保；换小号要等 BIND_LOCK。作保的签名 10 分钟内有效（防止旧签名被人拿去重放）
const BIND_TTL = 600e3, BIND_LOCK = 7 * 86400e3;
export const bindText = (main, sub, ts) => "AiLGNS 创世域名分红 · 主钱包作保\n主钱包：" + main + "\n小号：" + sub + "\n时间：" + ts + "\n只是签名，不花钱、不转账。让这个小号用我的持仓过签到门槛。";
// 纯计算：主钱包现在能不能给 sub 作保。old = KV 里这个主钱包现有的记录。返回 { ok, already, wait（还要等几天） }
export function bindCheck(old, sub, now) {
  if (old && old.s === sub) return { ok: true, already: true, wait: 0 };
  if (old && now - Number(old.t) < BIND_LOCK) return { ok: false, already: false, wait: Math.ceil((Number(old.t) + BIND_LOCK - now) / 86400e3) };
  return { ok: true, already: false, wait: 0 };
}
// m 真的在给 a 作保才返回 m，否则返回 ""
/* 站长 2026-11-27（客户反馈「主钱包已经作保了还是签不了，每天做这个要花很多时间」；站长问「能不能永久只要一次授权」）：
   作保本来就是签一次、一直有效，但有创世域名的钱包每换一台设备都要再手填一次放币钱包的地址，还很容易把两个钱包填反。
   现在作保时多记一条反查索引 bn:bs:<被作保的钱包> = 放币的钱包；查状态、签到时不带 m 就自动查出来。作保一次，以后永远不用再填。
   以前作保过的没有这条索引：第一次用到时把所有 bn:bm:* 补建一遍（只做一次，做完打标记 bn:bs:built）。 */
async function autoMain(kv, a) {
  try {
    let m = await kv.get("bn:bs:" + a);
    if (!m && !(await kv.get("bn:bs:built"))) {
      let cursor; const todo = [];
      for (let i = 0; i < 20; i++) { const r = await kv.list({ prefix: "bn:bm:", cursor }); (r.keys || []).forEach((k) => todo.push(k.name)); if (r.list_complete || !r.cursor) break; cursor = r.cursor; }
      for (const k of todo.slice(0, 400)) { try { const b = await kv.get(k, "json"); if (b && isAddr(b.s)) await kv.put("bn:bs:" + b.s, k.slice(6)); } catch (e) { /* 这一条补不上不影响别的 */ } }
      await kv.put("bn:bs:built", "1");
      m = await kv.get("bn:bs:" + a);
    }
    return isAddr(m || "") ? m : "";
  } catch (e) { return ""; }
}
async function mainOf(kv, a, m) { if (!isAddr(m) || m === a) return ""; const b = await kv.get("bn:bm:" + m, "json"); return b && b.s === a ? m : ""; }
const sh = (a) => a.slice(0, 6) + "…" + a.slice(-4);
export const dayOf = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
export const signText = (day, a) => "AiLGNS 创世域名分红 · 每日签到\n日期：" + day + "\n钱包：" + a + "\n只是签名，不花钱、不转账。";
// 小号带着主钱包签到：签名文字里多一行主钱包地址（和 bonus.js 页面里的一字不差）
export const signTextM = (day, a, m) => "AiLGNS 创世域名分红 · 每日签到\n日期：" + day + "\n钱包：" + a + "\n主钱包：" + m + "\n只是签名，不花钱、不转账。";
// 纯计算（方便单独测）：往一个钱包的本轮记录里记一天。返回 { rec, meta, fresh }；当天签过就原样返回 fresh = false
export function addDay(rec, day, held) {
  const d = Object.assign({}, (rec && rec.d) || {});
  const fresh = !(day in d);
  if (fresh) d[day] = held;
  const days = Object.keys(d), t = days.reduce((s, k) => s + (Number(d[k]) || 0), 0);
  return { rec: { d }, meta: { n: days.length, t, q: qOfRec(d), l: days.sort().slice(-1)[0] }, fresh }; // t：创世域名枚数合计（老规矩）；q：√ 票合计（千分之一票，方案 2）
}
// 纯计算：目录里各条的 metadata → 汇总（本轮签过的钱包数、今天签到的钱包数、总票数）
export function sumAll(metas, day) {
  let w = 0, today = 0, t = 0;
  for (const m of metas) { if (!m) continue; w++; t += qOfMeta(m); if (m.l === day) today++; }
  return { w, today, t: tk(t) };
}

// 纯计算：排行榜排序（方案 2：按 √ 票）。票多的在前；票一样，签到天数多的在前；再一样按地址（保证每次顺序一样）
export function rankRows(rows, day, top) {
  return rows.filter((r) => r && r.m && qOfMeta(r.m) > 0)
    .map((r) => ({ a: r.a, q: qOfMeta(r.m), n: Number(r.m.n) || 0, td: r.m.l === day }))
    .sort((p, q) => q.q - p.q || q.n - p.n || (p.a < q.a ? -1 : 1)).slice(0, top)
    .map((r) => ({ a: r.a, t: tk(r.q), n: r.n, td: r.td }));
}
// 纯计算：.ailgns 的 Transfer / NameRegistered 快照 + 创世编号表 → 这些钱包现在各有哪些创世域名 { 地址: [[创世编号, 名字]…]（编号从小到大） }
// 和 /api/name-owned 同一个规矩：主人 = 每个名字最后一次 Transfer 的接收方，所以挂在市场里的（在市场合约名下）、已销毁的（创世表里已删）都不算
export function genOf(xf, rg, g, want, isBanned) {
  const owner = {}, label = {}, out = {};
  xf.slice().sort((p, q) => p[0] - q[0]).forEach((l) => { if (l[1] && l[1][3] && l[1][2]) owner[l[1][3].toLowerCase()] = "0x" + l[1][2].slice(26).toLowerCase(); });
  rg.forEach((l) => { if (l[1] && l[1][1]) label[l[1][1].toLowerCase()] = decStr(l[2]); });
  for (const id of Object.keys(owner)) {
    const a = owner[id], no = g[id.slice(2)];
    if (!no || !want[a] || isStolen(id)) continue; /* ⚠️ 被盗名单上的不算（lib/stolen.js） */
    const nm = label[id]; if (!nm || (isBanned && isBanned(nm))) continue;
    (out[a] = out[a] || []).push([no, nm]);
  }
  for (const a of Object.keys(out)) out[a].sort((p, q) => p[0] - q[0]);
  return out;
}
const word = (r, i) => r.slice(2 + i * 64, 2 + (i + 1) * 64);
function decStr(r) { try { const off = parseInt(word(r, 0), 16) / 32, len = parseInt(word(r, off), 16), h = r.slice(2 + (off + 1) * 64, 2 + (off + 1) * 64 + len * 2); return len > 0 && len < 200 ? new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)))) : ""; } catch (e) { return ""; } }
const NAMES = "0xbc408e9d7350967e7247c917a086cb4ece0ed988", T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const TOP = 100, SHOW = 50; // 榜上最多 100 个钱包；每个钱包最多列 50 个名字（再多页面写「还有 N 枚」）

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
async function roundOf(kv) { const r = (await kv.get("bn:round", "json")) || {}; return Number(r.no) > 0 ? Number(r.no) : 1; }
// 这个钱包现在有几枚创世域名：用现成的 /api/name-owned（日志快照算的，挂单的、销毁的自然不在里面）
async function heldOf(origin, a) {
  const one = (o) => fetch(o + "/api/name-owned?a=" + a).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const j = (await one(origin)) || (origin === "https://ailgns.dev" ? null : await one("https://ailgns.dev"));
  if (!j || !Array.isArray(j.list)) return -1; // 读不到：让页面提示稍后再试，绝不当成 0 枚
  return j.list.filter((x) => Number(x.no) > 0).length;
}
async function rowsOf(kv, round) {
  const pre = "bn:s:" + round + ":", rows = []; let cursor;
  for (let i = 0; i < 20; i++) { // 一页 1000 个钱包，最多数 2 万个
    const p = await kv.list({ prefix: pre, cursor });
    p.keys.forEach((k) => rows.push({ a: k.name.slice(pre.length), m: k.metadata }));
    if (p.list_complete || !p.cursor) break;
    cursor = p.cursor;
  }
  return rows;
}
// 🏆 签到排行榜：KV 目录里的票数排好序，再配上每个钱包现在手里的创世域名。整份结果边缘缓存 60 秒
async function rankOf(kv, origin, round, day, ctx) {
  const cache = caches.default, ck = new Request("https://ailgns.dev/api/bonus/_rank?r=" + round + "&d=" + day);
  try { const hit = await cache.match(ck); if (hit) return await hit.json(); } catch (e) { /* 没缓存就现算 */ }
  const rows = await rowsOf(kv, round), list = rankRows(rows, day, TOP), want = {};
  list.forEach((r) => { want[r.a] = 1; });
  const one = (o, p) => fetch(o + p).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const get = (p) => one(origin, p).then((j) => j || (origin === "https://ailgns.dev" ? null : one("https://ailgns.dev", p)));
  let names = null; // 名字读不到：榜照样给，只是不带名字
  if (list.length) {
    const [xf, rg, gen] = await Promise.all([get("/api/name-logs?a=" + NAMES + "&t=" + T_XFER), get("/api/name-logs?a=" + NAMES + "&t=" + T_REG), get("/api/name-genesis")]);
    if (xf && xf.l && rg && rg.l && gen && gen.g) names = genOf(xf.l, rg.l, gen.g, want, banned);
  }
  list.forEach((r) => { const g = names ? names[r.a] || [] : null; r.gn = g ? g.length : -1; r.g = g ? g.slice(0, SHOW) : null; });
  const out = { day, round, w: rows.length, list, at: Date.now() };
  try { ctx.waitUntil(cache.put(ck, Response.json(out, { headers: { "cache-control": "public, max-age=" + (names || !list.length ? 60 : 10) } }))); } catch (e) { /* 存不了不影响 */ }
  return out;
}
async function allOf(kv, round, day, ctx) {
  const cache = caches.default, ck = new Request("https://ailgns.dev/api/bonus/_sum?r=" + round + "&d=" + day);
  try { const hit = await cache.match(ck); if (hit) return await hit.json(); } catch (e) { /* 没缓存就现算 */ }
  const s = sumAll((await rowsOf(kv, round)).map((r) => r.m), day);
  try { ctx.waitUntil(cache.put(ck, Response.json(s, { headers: { "cache-control": "public, max-age=60" } }))); } catch (e) { /* 存不了不影响 */ }
  return s;
}

// 最近两次开奖 + 奖池（余额 / 已抽中没发 / 下一轮攒了多少）：整份边缘缓存 60 秒（KV 读取是账单大头）
async function drawsOf(kv, round, ctx) {
  const cache = caches.default, ck = new Request("https://ailgns.dev/api/bonus/_draw?r=" + round);
  try { const hit = await cache.match(ck); if (hit) return await hit.json(); } catch (e) { /* 没缓存就现算 */ }
  const v = await drawView(kv, round);
  try { ctx.waitUntil(cache.put(ck, Response.json(v, { headers: { "cache-control": "public, max-age=60" } }))); } catch (e) { /* 存不了不影响 */ }
  return v;
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV; if (!kv) return json({ error: "签到暂时没开，稍后再试" }, 503);
  const u = new URL(ctx.request.url), a = (u.searchParams.get("a") || "").toLowerCase(), day = dayOf(Date.now());
  try {
    if (u.searchParams.get("draw")) { // 🎲 发奖机器人：开奖往前推一步 + 可以发的奖
      if (!ctx.env.BACKUP_KEY || u.searchParams.get("key") !== ctx.env.BACKUP_KEY) return new Response("forbidden", { status: 403 });
      return json(await drawTick(ctx.env, kv, Date.now(), rowsOf));
    }
    if (u.searchParams.get("aitest")) { // 上线后核对看图 AI 通不通（只读，什么都不写）：拿第一张宣传海报给 AI 看——海报本身不是朋友圈动态，正常应该判「不通过」
      if (!admOk(ctx.env, u.searchParams.get("key"))) return new Response("forbidden", { status: 403 });
      const x = ((await kv.get("po:list", "json")) || [])[0], im = x ? await kv.getWithMetadata("po:img:" + x.id, "arrayBuffer") : null;
      if (!im || !im.value) return json({ error: "没有海报可以拿来试" });
      const by = new Uint8Array(im.value); let bin = "";
      for (let i = 0; i < by.length; i += 0x8000) bin += String.fromCharCode.apply(null, by.subarray(i, i + 0x8000));
      const cn = !u.searchParams.get("claude"), t0 = Date.now(), res = await aiReview(ctx.env, ["data:" + ((im.metadata && im.metadata.type) || "image/jpeg") + ";base64," + btoa(bin)], cn);
      return json({ route: cn ? "Cloudflare 看图 AI" : "Claude", ms: Date.now() - t0, res });
    }
    if (u.searchParams.get("snap")) { const v = await snapView(kv, Number(u.searchParams.get("snap")) || 0); return v ? json(v) : json({ error: "没有这一轮的快照" }, 404); }
    const round = await roundOf(kv);
    if (u.searchParams.get("rank")) return json(await rankOf(kv, u.origin, round, day, ctx));
    const dv = await drawsOf(kv, round, ctx).catch(() => ({ draws: [], pool: null }));
    const out = { day, round, goal: GOAL, all: await allOf(kv, round, day, ctx), draws: dv.draws, pool: dv.pool };
    if (/^0x[0-9a-f]{40}$/.test(a)) {
      let mq = (u.searchParams.get("m") || "").toLowerCase(), m = await mainOf(kv, a, mq); // m：小号页面上记着的主钱包；真的在作保才算
      if (!m) { const am = await autoMain(kv, a); if (am) { const m2 = await mainOf(kv, a, am); if (m2) { m = m2; mq = ""; } } } // 页面没带、或带的不对：自动查谁在给它作保
      const [rec, held, hold, back] = await Promise.all([kv.get("bn:s:" + round + ":" + a, "json"), heldOf(u.origin, a), holdOf(m ? [a, m] : [a]), kv.get("bn:bm:" + a, "json")]);
      const d = (rec && rec.d) || {}, ks = Object.keys(d), wins = [];
      for (const v of dv.draws || []) if (v.st === "drawn" && (v.list || []).some((x) => x.a === a)) { const [w, d] = await Promise.all([kv.get(wKey(v.r, a), "json"), admPeek(kv, v.r, a)]); if (w) { const st = effSt(w.st, d); if (st !== w.st) { w.st = st; if (st === "gone" && d && d.st === "gone" && !w.drop) w.drop = { at: d.at, by: "admin", why: d.why || "" }; } if ((w.st === "up" || w.st === "bad") && Date.now() > Number(w.due) + GRACE) w.st = "gone"; wins.push(pubW(w)); } } // 过了截止 + 宽限的直接显示「已过期」（机器人 5 分钟内才会真正作废，这几分钟别让他以为还能传） // 我中的奖（最近两次开奖）；站长判过的按站长的显示（中奖记录可能被旧数据盖掉过）
      // ail / lgns：算进门槛的合计（钱包 + 质押的 LP + 作保的主钱包）；读不到是 -1。ok：够不够门槛（读不到是 null）。back：这个钱包自己正在给哪个小号作保
      out.me = { held, ail: hold ? hold.ail : -1, lgns: hold ? hold.lgns : -1, ailNeed: AIL_MIN, lgnsNeed: LGNS_MIN, ok: hold ? holdOk(hold) : null, main: m, mainBad: isAddr(mq) && !m ? mq : "",
        back: back && isAddr(back.s) ? { s: back.s, t: Number(back.t) || 0, lock: BIND_LOCK } : null, signed: day in d, days: ks.length, tickets: tk(qOfRec(d)), tpd: held > 0 ? tk(sqM(held)) : 0, wins };
    }
    return json(out);
  } catch (e) { return json({ error: "签到数据暂时没读到，稍后再试" }, 503); }
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV; if (!kv) return json({ error: "签到暂时没开，稍后再试" }, 503);
  let b; try { b = await ctx.request.json(); } catch (e) { return json({ error: "bad" }, 400); }
  if (b && b.action) { try { return await act(ctx, kv, b); } catch (e) { return json({ error: "没办成，稍后再试一次" }, 503); } }
  if (b && b.bind) { // 主钱包给小号作保：主钱包自己签名才算
    const main = String(b.main || "").toLowerCase(), sub = String(b.sub || "").toLowerCase(), ts = Number(b.ts), now = Date.now();
    if (!isAddr(main) || !isAddr(sub)) return json({ error: "钱包地址不对" }, 400);
    if (main === sub) return json({ error: "主钱包和小号不能是同一个地址" }, 400);
    if (!(ts > 0) || Math.abs(now - ts) > BIND_TTL) return json({ error: "签名过期了，请重新点一次" }, 400);
    let who = ""; try { who = recoverAddress(bindText(main, sub, ts), String(b.sig || "")); } catch (e) { who = ""; }
    if (who !== main) return json({ error: "签名核对失败，请用主钱包重新签一次" }, 400);
    try {
      const c = bindCheck(await kv.get("bn:bm:" + main, "json"), sub, now);
      if (!c.ok) return json({ error: "这个放币的钱包已经在给另一个钱包作保，" + c.wait + " 天后才能换。" }, 400);
      if (!c.already) await kv.put("bn:bm:" + main, JSON.stringify({ s: sub, t: now }));
      try { await kv.put("bn:bs:" + sub, main); } catch (e) { /* 反查索引记不上不影响作保：页面还能手填 */ }
      return json({ ok: true, already: c.already, main, sub });
    } catch (e) { return json({ error: "没记上，稍后再点一次" }, 503); }
  }
  const a = String((b && b.a) || "").toLowerCase(), day = dayOf(Date.now());
  if (!isAddr(a)) return json({ error: "钱包地址不对" }, 400);
  // 签名里带日期：跨零点那一两分钟里，昨天的签名也认（记在今天），省得客户白签一次
  const sig = String(b.sig || ""), mq = String(b.m || "").toLowerCase(), days2 = [day, dayOf(Date.now() - 300e3)];
  const rec1 = (t) => { try { return recoverAddress(t, sig) === a; } catch (e) { return false; } };
  const okPlain = days2.some((d) => rec1(signText(d, a))), okM = !okPlain && isAddr(mq) && mq !== a && days2.some((d) => rec1(signTextM(d, a, mq)));
  if (!okPlain && !okM) return json({ error: "签名核对失败，请用当前钱包重新签一次" }, 400);
  try {
    const held = await heldOf(new URL(ctx.request.url).origin, a);
    if (held < 0) return json({ error: "暂时没读到你的域名，过一分钟再点" }, 503);
    if (held === 0) return json({ error: "这个钱包里没有创世域名，签不了。刚买的等 1 分钟再点；挂在市场里卖的不算。" }, 400);
    const round = await roundOf(kv), key = "bn:s:" + round + ":" + a;
    const before = await kv.get(key, "json");
    if (!(before && before.d && day in before.d)) { // 今天还没签过的才核对余额（签过的直接回「已签」）
      const m = okM ? await mainOf(kv, a, mq) : "";
      if (okM && !m) return json({ error: "主钱包 " + sh(mq) + " 现在没有给这个小号作保。请先用主钱包打开这页，点「主钱包签名作保」。" }, 400);
      const hold = await holdOf(m ? [a, m] : [a]);
      if (!hold) return json({ error: "暂时没读到你的持仓，过一会儿再点" }, 503);
      if (!holdOk(hold)) return json({ error: "签到要持有至少 " + AIL_MIN + " 枚 AiLGNS，或者至少 " + LGNS_MIN + " 枚 LGNS（官方质押里的 LGNS、质押在官方流动性池里的 LP 也算）。现在算到 AiLGNS " + hold.ail + " 枚、LGNS " + hold.lgns + " 枚，还不够。" }, 400);
    }
    const r = addDay(before, day, held);
    if (r.fresh) await kv.put(key, JSON.stringify(r.rec), { metadata: r.meta });
    return json({ ok: true, already: !r.fresh, day, round, me: { held, signed: true, days: r.meta.n, tickets: tk(r.meta.q), tpd: tk(sqM(held)) } });
  } catch (e) { return json({ error: "没记上，稍后再点一次" }, 503); }
}

// 🎁 领奖 / 后台 / 发奖机器人（规矩在 lib/bonusdraw.js）
const admOk = (env, k) => !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY)); // 工单后台看截图、点「通过」用工单口令（和预言家、周榜一样）
const IMG_MIN = 4000, RV_MAX = 9, IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function act(ctx, kv, b) {
  const env = ctx.env, now = Date.now(), A = b.action;
  if (A === "shots") { // 中奖人交推广截图：不用签名（奖只发到中奖钱包，别人乱传也领不走），AI 当场看
    const a = String(b.a || "").toLowerCase(), r = Number(b.r);
    if (!isAddr(a) || !(r >= 1)) return json({ error: "参数不对，请刷新页面再试" }, 400);
    const imgs = Array.isArray(b.imgs) ? b.imgs.filter((x) => typeof x === "string") : [];
    if (!imgs.length || imgs.length > MAX_IMG) return json({ error: "请选 1～" + MAX_IMG + " 张截图" }, 400);
    if (imgs.some((x) => x.length > IMG_MAX || !IMG_RE.test(x))) return json({ error: "截图格式不对或太大，请换一张手机截图再试" }, 400);
    if (imgs.some((x) => x.length < IMG_MIN)) return json({ error: "截图太小（可能是一张白图），请重新截一张再传" }, 400);
    const ip = clientIp(ctx.request) || "x", rk = "bn:rl:" + ip; // 同一个网络 8 秒内只收一次，防乱刷
    if (now - Number((await kv.get(rk)) || 0) < 8000) return json({ error: "交得太快了，请等 10 秒再试" }, 429);
    await kv.put(rk, String(now), { expirationTtl: 60 });
    const w = await kv.get(wKey(r, a), "json");
    if (!w) return json({ error: "没找到这笔奖。请确认连的是中奖的那个钱包，刷新页面再试" }, 404);
    const adm = await admNow(kv, r, a), st0 = effSt(w.st, adm); // 站长判过的按站长的算：中奖记录可能是这个机房的旧数据（2026-12-04 第四轮复查）；两种读法取新的（第五轮）
    if (st0 === "ok" || st0 === "lock" || st0 === "paid") return json({ error: "这笔奖已经审核通过了，等机器人发就行" }, 400);
    if (st0 === "gone" && ((adm && adm.st === "gone") || w.drop)) return json({ error: "这笔奖团队审核没通过，按规则算放弃了，钱留在奖池滚到下一轮" }, 400);
    if (st0 === "gone" || ((st0 === "up" || st0 === "bad") && now > Number(w.due) + GRACE)) return json({ error: "已经过了领奖截止时间，这笔奖按规则算放弃了，钱留在奖池滚到下一轮" }, 400);
    if (st0 === "ai" && (now - Math.max(Number(w.upAt || 0), Number(w.aiAt || 0)) < 3 * 60e3 || now > Number(w.due) + GRACE)) return json({ error: "上次交的截图 AI 还在看，请过几分钟刷新页面看结果" }, 400); // aiAt：机器人正在补看；过了截止时间的不再收新图，截止前交的那批机器人照样补看（2026-12-03 第三轮复查：别人过了截止再传一张垃圾图，会把它推成「没通过」再被判过期）
    const off = st0 === "rv" ? Number(w.shots) || 0 : 0, nx = Number(w.nx) || (Number(w.b0) || 0) + (Number(w.shots) || 0); // nx：下一个没用过的截图格子。格子只写一次、不覆盖：重传的放在新格子里，后台、机器人不会读到这个机房缓存着的上一版图（2026-12-04 第五轮复查）。已经转人工的：新图接在后面，前面交的都留着，后台都能看（传图不用签名，别人乱传也盖不掉本人交的。2026-12-03 第三轮复查）
    const hs0 = []; for (const x of imgs) hs0.push(await hex256(x));
    const keep = hs0.map((h, k) => hs0.indexOf(h) === k && !(off && (w.h || []).includes(h))); // 转人工以后补传：一模一样的图不再占位置
    const nI = imgs.filter((x, k) => keep[k]), hs = hs0.filter((h, k) => keep[k]);
    if (!nI.length) return json({ error: "这张截图已经交过了，不用重复传" }, 400);
    if (off + nI.length > RV_MAX) return json({ error: "这笔已经交了 " + off + " 张截图，在等人工审核，不用再传了。要补充请到 DeBox 群里说一声" }, 400);
    for (const h of hs) { const o = await kv.get("bn:ih:" + h); if (o && o !== pid(w)) return json({ error: "这张截图别的中奖钱包已经交过了，同一张截图不能领两份。请截你自己发的那条朋友圈" }, 400); }
    if (st0 === "bad" && (w.lastH || []).length === hs.length && hs.every((h) => w.lastH.includes(h))) return json({ ok: true, st: "bad", same: 1, why: (w.ai && w.ai.why) || "", me: pubW(w) }); // 和上次没通过的是同一批图：结果一样，不再叫 AI
    for (let k = 0; k < nI.length; k++) await kv.put("bn:wi:" + r + ":" + a + ":" + (nx + k), nI[k], { expirationTtl: 60 * 86400 });
    for (const h of hs) await kv.put("bn:ih:" + h, pid(w), { expirationTtl: 60 * 86400 });
    const cc = String((ctx.request.cf && ctx.request.cf.country) || "");
    w.shots = off + nI.length; w.b0 = off ? Number(w.b0) || 0 : nx; w.nx = nx + nI.length; w.h = (off ? w.h || [] : []).concat(hs); w.upAt = now; w.cn = fromHK(ctx.request) || !cc || /^(CN|HK|MO)$/.test(cc) ? 1 : 0; // 大陆 / 香港 / 澳门 / 走香港中转 / 看不出来的：AI 只用 Cloudflare 自带的，不走 Claude（站长 2026-11-12 的规矩）
    if (st0 === "rv") { // 已经转人工：补的截图等站长看，不再叫 AI；告诉站长有新截图（后台那块不会自己刷新；同一笔半小时内只提醒一次，防乱刷。2026-12-03 复查）
      const d2 = await admPeek(kv, r, a); // 存图这一会儿站长可能刚判过：判了的不再写记录（目录读法，不受开头那次单条读的缓存影响。2026-12-04 第五轮）
      if (d2 && d2.st === "gone") return json({ error: "这笔奖团队审核没通过，按规则算放弃了，钱留在奖池滚到下一轮" }, 400);
      if (d2 && d2.st === "ok") return json({ error: "这笔奖已经审核通过了，等机器人发就行" }, 400);
      w.st = "rv"; await wPut(kv, w); // 先把图记进记录、再提醒站长：提醒要发推送，可能好几秒，先提醒再写的话这几秒里站长点的会被盖掉（2026-12-04 第四轮复查）
      const tk2 = "bn:rvt:" + r + ":" + a; let told = 0; try { told = Number(await kv.get(tk2)) || 0; } catch (e) { /* 读不到当没提醒过 */ }
      if (now - told > 30 * 60e3 && await toOwner(kv, w, "这笔已经转人工，又收到 " + nI.length + " 张新截图（现在共 " + w.shots + " 张，后台都能看；上传不用签名，不一定是本人传的）")) { try { await kv.put(tk2, String(now), { expirationTtl: 30 * 86400 }); } catch (e) { /* 记不上下次多提醒一次 */ } } // 提醒发成功了才记时间（单独一个键，不碰中奖记录）
      return json({ ok: true, st: "rv", me: pubW(w) });
    }
    w.st = "ai"; await wPut(kv, w); // 先记「AI 审核中」：他这时刷新页面能看到截图交上了
    const t0 = Date.now(), res = await judge(env, kv, w, nI, now, () => admPeek(kv, r, a));
    if (Date.now() - t0 < 1100) await sleep(1100 - (Date.now() - t0)); // 同一个键 1 秒内写两次会被 KV 拒绝
    await wPut(kv, w); // AI 看图那几秒站长判了的（res.adm）：上面「AI 审核中」那次写把站长的盖了，这里按站长的写回去
    if (res.adm === "gone") return json({ error: "这笔奖团队审核没通过，按规则算放弃了，钱留在奖池滚到下一轮" }, 400);
    if (res.adm === "ok") return json({ error: "这笔奖已经审核通过了，等机器人发就行" }, 400);
    return json({ ok: true, st: w.st, why: res.adm ? "" : res.why || "", wait: !res.adm && !!res.err, me: pubW(w) });
  }
  if (A === "says" || A === "view" || A === "approve") {
    if (!admOk(env, b.key)) return json({ error: "口令不对" }, 403);
    if (A === "says") { // 后台「中奖待认证」：要人工看的、AI 还没看成的、AI 已通过没发的（可以撤回）；还在等他交 / 重交截图的也列上（2026-12-03：传不了图的在群里说了，站长可以手动通过）。只列目录不逐条读
      const [all, adm] = await Promise.all([wRows(kv), admAll(kv).catch(() => new Map())]);
      const rows = all.map((x) => { const d = adm.get(x.r + ":" + x.a); return d ? Object.assign({}, x, { d, m: Object.assign({}, x.m, { st: effSt(x.m.st, d) }) }) : x; }).filter((x) => (Number(b.v) >= 2 ? ["rv", "ai", "ok", "bad", "up"] : ["rv", "ai", "ok"]).includes(x.m.st)); // 站长判过的按站长的显示（中奖记录可能被旧数据盖掉过）。v：新版后台才列「等他推广 / 没通过」的（旧版后台没有截止时间的拦法，2026-12-04 第五轮复查）
      return json({ list: rows.map((x) => ({ id: "bn:" + x.r + ":" + x.a, src: "bonus", kind: "bonus", day: "第 " + x.r + " 轮", name: x.a.slice(0, 6) + "…" + x.a.slice(-4), a: x.a, amt: Number(x.m.d) || 0, st: x.m.st, need: 0, bn: 0, due: Number(x.m.t) || 0, say: "", shots: Number(x.m.s) || 0, b0: Number(x.m.b) || 0, ai: Number(x.m.ai) || 0, video: false, has: Number(x.m.s) > 0, ok: x.m.st === "ok", why: x.m.y || "", seen: now, up: x.m.u == null ? -1 : Number(x.m.u) || 0, ab: Number(x.m.ab) || (x.d && x.d.st === "ok") ? 1 : 0, late: (x.m.st === "up" || x.m.st === "bad") && now > Number(x.m.t) ? 1 : 0 })) }); // late：过了截止时间，后台不能再点（几分钟内自动作废） // seen：这份列表是几点读的。点按钮时带回来，他在这之后又传了截图就拦下（状态名没变也拦，比如转人工以后补传）
    }
    const p = pidOf(b.id); if (!p) return json({ error: "没有这一笔" }, 404);
    if (A === "view") { const b0 = b.b != null ? Number(b.b) || 0 : Number(((await wPeek(kv, p.r, p.a)) || {}).b) || 0, img = await kv.get("bn:wi:" + p.r + ":" + p.a + ":" + (b0 + (Number(b.n) || 0))); return img ? json({ img }) : json({ error: "截图已经过期或没交" }, 404); } // b：列表上那一版截图从第几格开始（旧版后台不带：按目录里的，不用单条读——单条读会把这个机房的中奖记录缓存一分钟，紧接着点按钮就读到旧的。2026-12-04 第六轮复查）
    const [w, adm, wm] = await Promise.all([kv.get(wKey(p.r, p.a), "json"), admNow(kv, p.r, p.a), wPeek(kv, p.r, p.a)]); // wm：目录里的那份（单条读可能是这个机房缓存的旧版，机器人刚锁 / 刚发的看不到）
    if (!w) return json({ error: "没有这一笔" }, 404);
    const st0 = effSt(w.st, adm); // 合上站长以前的决定（中奖记录可能被旧数据盖掉过）
    if (st0 === "paid" || st0 === "lock" || (wm && (wm.st === "paid" || wm.st === "lock"))) return json({ error: "这笔已经发出去了（或者机器人正在发）" }, 400);
    if (st0 === "gone") return json({ error: "这笔已经作废了（过了截止时间或判了不通过），钱已经回到奖池" }, 400); // 作废的不能再救回来：钱可能已经算进下一轮
    if (st0 === "ai" && now - Math.max(Number(w.upAt || 0), Number(w.aiAt || 0)) < 3 * 60e3) return json({ error: "AI 正在看他的截图（最多 3 分钟），等一会儿刷新再点" }, 400); // 免得和 AI 的结果互相覆盖
    if ((st0 === "up" || st0 === "bad") && now > Number(w.due)) return json({ error: "已经过了领奖截止时间，系统几分钟内会自动作废（钱回奖池），不能再操作" }, 400); // 后台的截止就是 due（中奖人传图还有 2 分钟宽限，过期作废在那之后）：站长最后一下和自动作废至少隔 2 分钟，不会互相盖掉（2026-12-04 第四轮复查）
    if (!b.st && (st0 === "up" || st0 === "bad")) return json({ error: "后台页面是旧版本，请刷新后台再点" }, 409); // 旧版后台不带 st，也不知道截止时间：这两种状态只让新版后台点（2026-12-04 第五轮复查）
    if (b.st && st0 !== b.st) return json({ error: "这笔的状态和你看到的不一样了（可能他刚传了截图，也可能你刚点过、列表还没跟上），列表已刷新，请再看一眼再点" }, 409); // 后台这块不会自己刷新：别照着旧画面判（2026-12-03 复查）
    const upNow = Number(w.upAt || 0), upSaw = b.up == null ? -1 : Number(b.up); // up：列表上那一行是哪一版截图（交截图那一刻的时间）
    if (upSaw >= 0 ? upNow !== upSaw : Number(b.seen) > 0 && upNow > Number(b.seen) - 90e3) return json({ error: "他在你打开列表前后刚传了截图，列表可能还没跟上，请过一分钟刷新、看了新截图再点" }, 409); // 老记录（列表里没有 u）：列表最多晚一分钟左右，读列表前 90 秒内或之后传过图的都拦下（2026-12-04 第四轮复查）
    if (b.drop === true && st0 === "ok") return json({ error: "这笔已经审核通过了。确实不行，先点「撤回通过」，再判不通过" }, 400);
    const okAt0 = Math.max(Number(w.okAt || 0), adm && adm.st === "ok" ? Number(adm.at) || 0 : 0), back = st0 === "ok" && b.ok === false && b.drop !== true; // back：撤回通过
    const late = back && now - okAt0 >= LOCK_WAIT - 60e3; // 通过已经超过 2 分钟才撤回：机器人可能正好在锁、在发，拦不拦得住说不准，照实告诉站长（2026-12-04 第五轮复查）
    const d = b.drop === true ? { st: "gone", at: now, why: String(b.why || "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 80) } : b.ok === false ? { st: "rv", at: now } : { st: "ok", at: now };
    await admPut(kv, p.r, p.a, d); // 只记站长的决定：只有这里写，中奖人传图、AI、机器人都盖不掉（2026-12-04 第四轮复查）。中奖记录不在这里改（第六轮复查：读到的可能是旧版，整条写回会盖掉机器人刚记的发放中 / 已发），各处都按这份决定算，机器人每 5 分钟把记录改过来
    if (d.st === "gone") { w.st = "gone"; w.goneAt = now; w.drop = { at: now, by: "admin", why: d.why }; } // ❌ 不通过：算放弃，钱回奖池滚到下一轮（站长 2026-12-03）。这几行只改手里这份、用来写下面的通知，不存回去
    else if (d.st === "rv") { w.st = "rv"; w.okOff = now; } else { w.st = "ok"; w.ok = { at: now, by: "admin" }; w.okAt = now; }
    if (w.st === "ok") await tellOk(kv, w);
    if (w.st === "gone") await tellDrop(kv, w);
    if (back) await tellHold(kv, w); // 他可能已经收到「审核通过」：告诉他先不发、以这条为准
    return json({ ok: true, st: w.st, late: late ? 1 : 0 });
  }
  if (A !== "lock" && A !== "unlock" && A !== "paid") return json({ error: "不认识的操作" }, 400);
  if (!env.BACKUP_KEY || b.key !== env.BACKUP_KEY) return new Response("forbidden", { status: 403 });
  const p = pidOf(b.id); if (!p) return json({ error: "没有这笔" }, 404);
  const w = await kv.get(wKey(p.r, p.a), "json"); if (!w) return json({ error: "没有这笔" }, 404);
  if (A === "lock") { // 机器人买币之前先锁住：只有「审核通过，等发放」的才给锁；站长判过的按站长的（判了不通过 / 撤回的永远不锁）
    const adm = await admNow(kv, p.r, p.a), st0 = effSt(w.st, adm); // 两种读法取新的；读不到就抛错 → 503，机器人这轮不发
    if (st0 !== "ok") return json({ ok: false, st: st0 });
    const okAt = Math.max(Number(w.okAt || 0), adm && adm.st === "ok" ? Number(adm.at) || 0 : 0);
    if (now - okAt < LOCK_WAIT) return json({ ok: false, st: "ok", wait: Math.ceil((LOCK_WAIT - (now - okAt)) / 1000) }); // 通过满 3 分钟才锁：站长通过后 2 分钟内点的「撤回 / 不通过」一般各机房都看得到了；再晚的不保证（后台会提示）（2026-12-04 第四、五轮复查）
    w.st = "lock"; w.lock = now; await wPut(kv, w);
    return json({ ok: true, a: w.a, amt: w.dai });
  }
  if (A === "unlock") { // 锁了以后一枚币都没买到（钱没动）：放回去，下轮再来
    if (w.st !== "lock" || w.tx) return json({ ok: false });
    w.st = "ok"; delete w.lock; await wPut(kv, w);
    return json({ ok: true });
  }
  if (!/^0x[0-9a-f]{64}$/.test(String(b.tx || ""))) return json({ error: "交易哈希不对" }, 400);
  if (w.tx) return json({ ok: true, already: true });
  w.tx = b.tx; w.paidAt = now; w.ail = Math.max(0, Math.round(Number(b.ail || 0) * 1e6) / 1e6); w.st = "paid";
  await wPut(kv, w);
  try { await pushInbox(kv, w.a, "sys", "✅ 创世域名分红到账\n第 " + w.r + " 轮的 " + w.dai + " DAI 已在本站 OTC 买成 " + w.ail + " AiLGNS，转到这个钱包。\n📣 欢迎把到账截图发到 DeBox 的 AiLGNS 群里晒一晒。", "#/scan/" + w.a); } catch (e) { /* 通知失败不影响记账 */ }
  return json({ ok: true });
}
