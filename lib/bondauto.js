// 「提前确认一次，到点替你发」的后台：债券「自动领」+ LGNS 销毁「自动抢」（站长 2026-12-30：「写」「需要持有创世域名才能使用」「创世域名设置主钱包才能使用」；销毁：「对，做成到点自动发的那种。准确」）
// 客户把钱包里 Anubis 的节点换成 https://ailgns.dev/api/rpc，提前在自己钱包里点一次确认；签好的那一笔先压在这里，到点才发出去。
// 资金上的规矩：
//   · 我们手里只有两种签好的交易：「替自己领债券」（LGNS 只会到他自己钱包）、「销毁自己的 500 LGNS，算力记给自己」。改一个字签名就作废，谁拿到都转不走东西。不要私钥、不收押金、不收费，站长不垫一分钱
//   · 只压这两种：发给官方那两个合约、金额 0、末尾带本功能记号的；别的交易一律马上转发，绝不压。另外存着一样：约销毁以前签的「取消单」（给自己转 0 个 DAI，2027-01-01），见下面「取消单」那一段
//   · 债券：不许早于整点上链（链上 57 笔提前到的全败）。看见 59:59 那个区块封好了才发，它后面紧跟着的就是整点那一块（站长 2026-12-30：「更快」）；
//     按整点试跑领不到的、这一场装不下的不发，留到下一场，不让客户白付手续费
//   · 销毁：500 LGNS 烧了就拿不回来，所以只在签名里写的那一天 11:59 发，别的时候绝不替他发；取消的、作废的、过了那一场的，签名当场擦掉
//   · 一个创世域名同时只能约一个钱包：转到新钱包再约，原来那边的预约就作废；自动领替一个钱包领到以后，24 小时内别的钱包不能再用它约（站长 2026-12-30：「限制下高频流转创世域名，防止一个域名占满名额」）
//   · 客户又发了别的交易：同一个序号的，预约作废；序号更大的，先占掉序号，钱包不会卡住。销毁的用取消单占，那 500 LGNS 的一笔直接作废；没有取消单的、债券的，把压着的那一笔放出去占（销毁的要当场问过官方合约、确定会失败才放。能成的绝不放，不然就在他没约的那天真烧掉了）
// 用的人：functions/api/rpc.js（钱包连的节点）、functions/api/bond-auto.js（页面和闹钟）。闹钟是 lib/bell.js 借现成的动静敲的，不另装程序
import { keccak256 } from "./evmsig.js";
import { parse, toHex } from "./signedtx.js";
import { NAMES, primaryName, rpc } from "./oracle.js";
import { isStolen } from "./stolen.js";
import { NODE_RPC, RPCS } from "./teamlib.js";
import { pushInbox } from "./inbox.js";
import { alertOwner } from "./alert.js";
import { fromHK } from "./clientip.js";

export const FIX = "0x3f403751975e1eb06d95901f7ff246513444e71f", LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8", LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b"; // 官方固定价债券池 / LGNS / 官方算力合约
export const MARK = "61696c672d6175746f"; // 交易末尾的 "ailg-auto"：官方合约不看它，我们靠它认出「这一笔要压着」
export const HOUR = 3600e3, DAY = 24 * HOUR, KEEP = DAY, MAX = 20, BMAX = 400; // 债券一次预约管 24 小时、先限 20 个钱包同时在排；销毁一次只管一场、先限 400 个（站长 2026-12-31：「加到400」，正好是官方一天的份数。都是试运行）
const OPEN = 14340e3, B500 = "ffa6b88a" + (500n * 10n ** 9n).toString(16).padStart(64, "0"); // 每天北京时间 11:59 = UTC 3:59；burnForPower(正好 500 LGNS)，官方一次最多就是这么多
const isB = (r) => r.call === B500, KIND = (burn) => (burn ? "call='" : "call<>'") + B500 + "'"; // 这一单是销毁还是领债券：看它要做什么
/// 离现在最近的那次开场：11:59 的销毁，或者整点的债券
export const nearest = (now) => { const b = Math.round((now - OPEN) / DAY) * DAY + OPEN; return Math.abs(now - b) < 30e3 ? b : Math.round(now / HOUR) * HOUR; };
const ROOM = 30000n * 10n ** 9n; // 一场最多放 3 万枚
const FEE_MAX = 5n * 10n ** 18n, FEE_MAXB = 17n * 10n ** 18n; // 手续费上限超过 5 DAI 的不收：多半是哪里算错了。销毁的放到 17：欧易自己再放大一次也到不了；五个节点 2026-12-31 量过，17.75 以内都收
// 销毁的建议出价（gwei，钱包最后签出来的那个数）。以后改价只改这一处：页面和说明里的价、要留多少 DAI，都跟着它变
// 站长 2027-01-01：「加3倍的gas」「按照建议的3倍以上开工」。那一场的 400 个名额，别人拿走 250 个，其中 239 个出价比我们的 6,120 高、只有 42 个高过 20,000；照那一场倒推：大家 DAI 都够，出 22,200 能中九成，对手再涨五成也还有近九成
export const BID = 22200;
// 销毁：几百人抢头两秒，按出价排。2026-12-31 那一场，照网页给的价（3,000 / 3,600 gwei）出的 62 个全中；钱包自己填成网络最低价 12 gwei 的 38 个只中 6 个，还占着名额。
// 所以低于 2,000 gwei 的不收；以前收下的照样替他发，但不算占名额
const TIP_BURN = 2000n * 10n ** 9n, cheap = (r) => isB(r) && BigInt(r.fee) < BigInt(r.gas) * BigInt(BID) * 10n ** 9n / 2n;
const TIP_MIN = 12n * 10n ** 9n; // 出价低于 12 gwei 的不收：节点不要，压着只会白占前面的位子
const XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", LINK = "#/power?tab=bond", BLINK = "#/power?tab=burn";
const EVT = "0x16b309670cfc6e855d1def7ee55e395827e8a8694f4c701ffe0adbc7b75121cc"; // 官方算力合约「销毁成功」的事件：数据 = 销毁了多少、拿到多少算力
// 官方合约的读法：一场总数 / 这一场已经领走 / 已经领走的是第几个小时的 / 某钱包一共能领 / 某钱包第几笔能领
const V = { cap: "0x440f3da3", used: "0xa07fa7a1", hour: "0xf4f9e5b6", total: "0x267e8ab6", one: "0x6f5244b1" };
// 末尾 = 记号 + 到什么时候为止（秒，4 字节；销毁的写的是哪一场）+ 取消用的锁（页面随机口令的哈希，8 字节）。都在客户签名里，别人改不了
// 2027-01-01 起销毁的再多带 7 字节：Gas 上限最少要多少（3）、出价最少要多少 gwei（3）、1 = 加价重约、他同意把老的那一单先放掉（1）。钱包会自己改这两个数，签出来比它们低的不收：收下也是白扣矿工费
const SHAPE = new RegExp("^(d1058e59|379607f5[0-9a-f]{64}|" + B500 + ")" + MARK + "([0-9a-f]{8})([0-9a-f]{16})(?:([0-9a-f]{6})([0-9a-f]{6})(0[01]))?$");

const pad = (a) => a.slice(2).padStart(64, "0"), W = (v) => (v && v.length > 2 ? BigInt(v) : 0n), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const low = (x) => String(x || "").toLowerCase(), isAddr = (x) => /^0x[0-9a-f]{40}$/.test(x), isHash = (x) => /^0x[0-9a-f]{64}$/.test(x);
const no = (message) => ({ e: { code: -32000, message } });
export const marked = (x, raw) => (x ? (x.to === FIX || x.to === LEDGER) && x.data.includes(MARK) : low(raw).includes(MARK)); // 发给官方这两个合约、带记号的，一律不许直接发出去；拆不开的也看一眼
/// 是不是一笔合格的预约；不是返回 null。领债券只能发给债券池，销毁只能发给算力合约，写的时间还必须正好是某一天的 11:59
export function booking(x) {
  const m = x && x.value === 0n && x.chain === 6714 && SHAPE.exec(x.data), burn = !!m && m[1] === B500, until = m ? parseInt(m[2], 16) * 1000 : 0;
  return m && x.to === (burn ? LEDGER : FIX) && (!burn || until % DAY === OPEN) ? { call: m[1], until, lock: m[3], burn, need: BigInt("0x" + (m[4] || 0)), want: BigInt("0x" + (m[5] || 0)) * 10n ** 9n, up: m[6] === "01" } : null;
}

// ---------- 问节点 ----------
export async function ask(u, text, ms, stop) { // stop：几个节点一起问的，有一个答了就把别的都挂断。同时最多开 6 条线，不挂断的话卡死的节点会占着线，拖慢后面的
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms), off = () => c.abort();
  if (stop) stop.addEventListener("abort", off);
  try { const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: text, signal: c.signal }); return JSON.parse(await r.text()); }
  finally { clearTimeout(t); if (stop) stop.removeEventListener("abort", off); }
}
const soon = (p, ms) => Promise.race([p, sleep(ms).then(() => { throw new Error("slow"); })]); // 数据库卡住的，过了时间当它坏了，不陪它等
const pack = (Q) => JSON.stringify(Q.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params })));
const most = (u) => (/ailgns/.test(u) ? 400 : 900); // 一次最多往这个节点塞几问、几笔。2026-12-31 量的：官方节点 1,000 收、1,323 整批不收；我们自己的 400 收、401 整批不收
const unpack = (j, n) => { if (!Array.isArray(j)) return null; const o = new Array(n).fill(null); for (const x of j) if (x && x.id >= 0 && x.id < n) o[x.id] = x; return o; };
const val = (x) => (x && x.result !== undefined && x.result !== null ? x.result : null);
const busy = (x) => !!(x && x.error && x.error.code !== 3 && !/revert|gas|opcode/i.test(x.error.message || "")); // 节点自己忙、没答上来；不是合约说「领不到」
// 同一批问题五个节点都问，谁先答全用谁的；没答全的隔 gap 毫秒再问，到 end 为止。都没答全返回 null
function race(Q, ok, end, gap) {
  const t = pack(Q), c = new AbortController();
  return new Promise((yes) => {
    let done = false, left = RPCS.length;
    const fin = (x) => { if (!done) { done = true; c.abort(); yes(x); } };
    RPCS.forEach(async (u) => {
      while (!done && Date.now() < end) {
        const x = await ask(u, t, 2500, c.signal).then((j) => unpack(j, Q.length), () => null);
        if (!done && x && ok(x)) fin(x);
        if (!done) await sleep(gap || 150);
      }
      if (!--left) fin(null);
    });
  });
}
// 连交易池里的也算上，他下一笔该是第几号：五个节点都问，取最大的（慢一拍的节点答的是旧数）；都没答上来是 -1
const nextOf = async (a) => Math.max(...await Promise.all(RPCS.map((u) => ask(u, pack([["eth_getTransactionCount", [a, "pending"]]]), 2500).then((j) => { const n = parseInt(val(unpack(j, 1)[0]), 16); return n >= 0 ? n : -1; }).catch(() => -1))));
const nonceOf = async (a) => { const x = await race([["eth_getTransactionCount", [a, "latest"]]], (r) => !!val(r[0]), Date.now() + 4000); return x ? parseInt(val(x[0]), 16) : -1; };
// 约销毁的：序号和手里的 DAI 一起问。DAI 没问到的是 -1，当他够
const handOf = async (a) => { const x = await race([["eth_getTransactionCount", [a, "latest"]], ["eth_getBalance", [a, "latest"]]], (r) => !!val(r[0]), Date.now() + 4000); return x ? [parseInt(val(x[0]), 16), val(x[1]) ? BigInt(val(x[1])) : -1n] : [-1, -1n]; };
// 问题多、一次装不下的，同一个节点分几次、一次接一次地问（不多占往外连的线）；哪一次没答上来，那几问就空着
async function askMany(u, Q, ms) {
  const end = Date.now() + ms, k = most(u), out = [];
  for (let i = 0; i < Q.length; i += k) { const q = Q.slice(i, i + k), left = end - Date.now(); out.push(...(left > 50 && await ask(u, pack(q), left).then((j) => unpack(j, q.length), () => null) || q.map(() => null))); }
  return out;
}
// 广播一批签好的交易：五个节点（或者指定的 to）一起发，每一笔只要有一个节点收下就算发出去了。返回 { r: 每一笔的结果（true 或错误）, rest: 还没答完的节点 }
const OFF = RPCS.filter((u) => u !== NODE_RPC), MUTE = { code: -32000, message: "no node answered" };
export function cast(raws, ms, to) {
  const N = raws.length, L = to || RPCS, out = raws.map(() => null);
  // 节点是一笔一笔收的：人多的时候，每个节点从不同的地方开始排，谁都不会在五个节点上都排在最后。一次塞不下的分两批、同时发：官方四个 + 自己的两批，正好 6 条线，是一次请求能开的上限
  const parts = L.flatMap((u, k) => { const at = Math.floor(k * N / L.length), I = raws.map((_, i) => (i + at) % N), P = []; for (let i = 0; i < N; i += most(u)) P.push([u, I.slice(i, i + most(u))]); return P; });
  let tell; const early = new Promise((ok) => { tell = ok; });
  const rest = Promise.all(parts.map(([u, I]) => ask(u, pack(I.map((i) => ["eth_sendRawTransaction", [raws[i]]])), ms || 8000).then((j) => unpack(j, I.length), () => null).then((x) => {
    I.forEach((i, q) => { const y = x && x[q], m = String((y && y.error && y.error.message) || ""); if (val(y) || /already known|known transaction/i.test(m)) out[i] = true; else if (y && y.error && out[i] !== true) out[i] = y.error; });
    if (out.every((y) => y === true)) tell();
  }))).then(() => tell());
  return early.then(() => ({ r: out.map((y) => y || MUTE), rest }));
}

// ---------- 存单（D1）----------
// st：held 压着 / sent 发出去了等结果 / done 领到了 / fail 上链了没领到 / void 客户又发了别的交易，作废 / drop 客户取消或换了新的 / late 过期了没发
const ready = new WeakSet();
export async function open(env) { // 打开数据库；打不开返回 null（平常的请求和交易照样转发，不能连累客户的钱包）
  const db = env.CNH_DB || null;
  try {
    if (db && !ready.has(db)) {
      await soon(db.batch([
        db.prepare("CREATE TABLE IF NOT EXISTS ba_tx (h TEXT PRIMARY KEY, a TEXT NOT NULL, n INTEGER NOT NULL, raw TEXT NOT NULL, call TEXT NOT NULL, lock TEXT NOT NULL, gas TEXT NOT NULL, fee TEXT NOT NULL, until INTEGER NOT NULL, st TEXT NOT NULL, t INTEGER NOT NULL, t2 INTEGER NOT NULL, hr INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, why TEXT NOT NULL DEFAULT '', got TEXT NOT NULL DEFAULT '0', paid TEXT NOT NULL DEFAULT '0')"),
        db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS ba_one ON ba_tx (a) WHERE st='held'"), // 一个钱包同时只压一笔
        db.prepare("CREATE INDEX IF NOT EXISTS ba_who ON ba_tx (a, t)"),
        db.prepare("CREATE TABLE IF NOT EXISTS ba_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, t INTEGER NOT NULL)"),
        db.prepare("CREATE TABLE IF NOT EXISTS ba_tk (a TEXT NOT NULL, n INTEGER NOT NULL, raw TEXT NOT NULL, fee TEXT NOT NULL, st TEXT NOT NULL, t INTEGER NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (a, n))"), // 取消单，见 spare
      ]), 4000);
      ready.add(db);
    }
    return db;
  } catch (e) { return null; }
}
const all = async (db, s, ...a) => (await db.prepare(s).bind(...a).all()).results || [];
const run = async (db, s, ...a) => ((await db.prepare(s).bind(...a).run()).meta || {}).changes || 0;
const put = (db, k, v) => run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, t=excluded.t", k, v, Date.now());
export const heldRaw = async (db, h) => { const r = await soon(all(db, "SELECT raw FROM ba_tx WHERE h=? AND st='held'", h), 3000); return r.length ? r[0].raw : ""; };

// ---------- 谁能用：主名字是创世域名，而且还在自己名下 ----------
let map = null; // { t, g } 创世编号表（/api/name-genesis，1 万个卖完了，只会因为销毁变少），留 10 分钟
export async function gate(db, origin, a, fresh) { // fresh：不用 10 分钟内的旧结果，当场去链上看
  const c = db && !fresh ? (await all(db, "SELECT v, t FROM ba_kv WHERE k=?", "g:" + a).catch(() => []))[0] : null;
  if (c && Date.now() - c.t < 600e3) { const g = JSON.parse(c.v); if (g.no) return g; } // 查过、合格的 10 分钟内不重查；不合格的每次都重查，客户刚设好主名字马上就能用
  const name = await primaryName(a), out = { name, no: 0 };
  if (name.endsWith(".ailgns")) {
    const id = toHex(keccak256(new TextEncoder().encode(name.slice(0, -7))));
    if (!map || Date.now() - map.t > 600e3) { const j = await fetch(origin + "/api/name-genesis").then((r) => r.json()); if (!j || !j.g) throw new Error("genesis"); map = { t: Date.now(), g: j.g }; }
    if (map.g[id] && !isStolen(id) && low(await rpc("eth_call", [{ to: NAMES.ailgns, data: "0x6352211e" + id }, "latest"])).slice(-40) === a.slice(2)) out.no = map.g[id];
  }
  if (db && out.no) await put(db, "g:" + a, JSON.stringify(out)).catch(() => {});
  return out;
}
// 同一个创世域名，还有哪些别的钱包在用：正约着的 + 24 小时内替它领到过的。哪个钱包用的是哪个域名，看它最后一次查合格时记下的编号（上面 g: 那一行，留 3 天）
const SAME = "a<>? AND a IN (SELECT substr(k,3) FROM ba_kv WHERE substr(k,1,2)='g:' AND v LIKE ?)", tail = (no) => '%,"no":' + no + "}";
const twins = (db, a, no) => all(db, "SELECT * FROM ba_tx WHERE " + SAME + " AND (st='held' OR st IN ('sent','done') AND hr>?)", a, tail(no), Date.now() - DAY);
const rest = (L) => Math.max(0, ...L.filter((r) => r.st !== "held" && !isB(r)).map((r) => r.hr + DAY)); // 自动领：到什么时候才能换钱包。销毁的一天只有一场，本来就隔着 24 小时，不用另外等
const shut = (r, now) => { const H = isB(r) ? r.until : Math.round(now / HOUR) * HOUR; return now > H - 20e3 && now < H + (isB(r) ? 601e3 : 15e3); }; // 正在开场，可能已经发出去了：不能取消，也不能作废。销毁的要等看过链上结果（settle，400 个人要看好几轮）；10 分钟都没人看，才放他自己取消

// ---------- 钱包发来一笔签好的交易 ----------
const bj = (ms) => new Date(ms + 8 * HOUR).toISOString().slice(11, 16);
const num = (v, d, k, up) => { const s = 10n ** BigInt(d - k), c = (BigInt(v) + (up ? s - 1n : 0n)) / s, u = 10n ** BigInt(k); return (c / u).toLocaleString("en-US") + "." + String(c % u).padStart(k, "0"); };
const SAY = {
  done: (r) => "🎉 债券自动领成功\n" + (r.why === "gap" ? "" : bj(r.hr || Date.now()) + " 那一场") + "领到 " + num(r.got, 9, 2) + " LGNS，已经在你的钱包里，手续费 " + num(r.paid, 18, 3, 1) + " DAI。还有没领完的，再约一次就行。",
  fail: (r) => "债券这次没领到\n" + (r.why === "gap" ? "你发了别的交易，排在它前面的预约只能先发出去，不在整点，没领到。" : bj(r.hr || Date.now()) + " 那一场没领到。") + "债券没少，手续费扣了 " + num(r.paid, 18, 3, 1) + " DAI。" + (r.why === "gap" ? "还想自动领，再约一次就行。" : "技术人员会继续升级优化，再约一次，下一场接着来！"),
  void: () => "债券自动领的预约作废了\n约好以后，这个钱包又发了别的交易。预约没发出去，没花钱，债券也没动。还想自动领，重新约一次。",
  moved: (n) => "债券自动领的预约作废了\n创世域名「" + n + "」换到别的钱包里约了，一个创世域名同时只能约一个钱包。你这边的预约没发出去，没花钱，债券也没动。",
  late: () => "债券自动领的预约到期了\n24 小时里一直没排上，没发出去，没花钱。还想自动领，再约一次。",
};
const md = (ms) => { const d = new Date(ms + 8 * HOUR); return d.getUTCMonth() + 1 + " 月 " + d.getUTCDate() + " 日 11:59"; };
const WHYB = { stake: "官方算进去的质押不够 20,000 LGNS。", weeks: "这个钱包 4 周内销毁过，官方还不让再来。", lgns: "钱包里不够 500 LGNS，或者授权被改小了。", gas: "钱包里的 DAI 不够付手续费。", gap: "钱包里还有一笔更早的交易没上链。", rule: "官方合约那时候不让这个钱包销毁。" };
const AGAIN = "还要在欧易里也取消一次：把网络切到 Anubis，点开 DAI，往下看它的「交易历史」，找到没完成的那笔销毁（多半写着「合约交互」），点「取消交易」（你自己发的转账别取消）。不取消，后面发的交易都会卡住。后面已经排着的，前面一通就可能自动发出去，不想要的先取消它们。"; // 我们擦掉了，钱包不知道，还当它占着序号
const lost = (v) => { v = BigInt(v || 0); return !v ? "没花钱" : v < 10n ** 16n ? "手续费不到 0.01 DAI" : "用取消单顶掉它扣了约 " + num(v, 18, 1, 1) + " DAI"; }; // 平常不到 0.01；钱包记着约销毁时的高价的，能到几毛
const SAYB = {
  done: (r) => "🎉 LGNS 销毁抢到了\n" + (r.why === "gap" || r.why === "up" ? "" : md(r.until) + " 那一场，") + "销毁了 500 LGNS，" + (BigInt(r.got) ? "拿到 " + (BigInt(r.got) / 10n ** 18n).toLocaleString("en-US") + " 算力" : "算力以官方页面为准") + "，手续费 " + num(r.paid, 18, 3, 1) + " DAI。官方规定隔 4 周才能再来。",
  fail: (r) => r.why === "up" ? "LGNS 销毁：原来那一单已经作废\n你点了「加价重约」，原来出价低的那一单提前放掉了，扣了 " + num(r.paid, 18, 3, 1) + " DAI 矿工费，LGNS 没少。新的一单约上没有，打开「抢算力」那一页就能看到。" : "LGNS 销毁这次没抢到\n" + (r.why === "gap" ? "你发了别的交易，排在它前面的预约只能提前发出去，没到约好的那一场，没抢到。" : md(r.until) + " 那一场没抢到。") + "LGNS 没少，手续费扣了 " + num(r.paid, 18, 3, 1) + " DAI。" + (r.why === "gap" ? "还想抢，再约下一场。" : "技术人员会继续升级优化，再约一次，下一场接着来！"),
  void: (r) => "LGNS 销毁的预约作废了\n约好以后，这个钱包又发了别的交易。预约没发出去，LGNS 没动，" + lost(r && r.paid) + "。还想抢，重新约一次。",
  moved: (n, tk) => "LGNS 销毁的预约作废了\n创世域名「" + n + "」换到别的钱包里约了，一个创世域名同时只能约一个钱包。你这边的预约没发出去，LGNS 没动，" + lost(tk) + "。" + (tk ? "" : AGAIN),
  late: (r) => "LGNS 销毁的预约没成\n" + (r.why === "lost" ? "发出去了，但一直没上链，多半是被节点丢掉了。LGNS 动没动，以钱包记录为准。" : (WHYB[r.why] || "我们这边没能替你发出去，技术人员会去查原因。") + "LGNS 没动，" + lost(r.tk) + "。") + (r.tk ? "" : AGAIN) + "还想抢，再约下一场。",
  left: () => "LGNS 销毁：取消还差一步\n预约早就不算数了，LGNS 没动。可是替你占序号的那张取消单一直没发成，欧易里可能还显示它没完成。" + AGAIN,
};
// 换状态 + 通知本人。同一次变化只有一个人能改成，不会重复通知。销毁的过了那一场就擦掉签名；领债券的过期了还留几天，给钱包后面的交易让路用
async function turn(env, db, r, st, got, paid, lock = "") {
  const end = st === "done" || st === "fail" || st === "void" || isB(r) && st === "late", say = (isB(r) ? SAYB : SAY)[st];
  if (!await run(db, "UPDATE ba_tx SET st=?, t2=?, got=?, paid=?, raw=CASE WHEN ?=1 OR ?='late' AND EXISTS (SELECT 1 FROM ba_tk WHERE ba_tk.a=ba_tx.a AND ba_tk.n=ba_tx.n) THEN '' ELSE raw END WHERE h=? AND st=?" + lock, st, Date.now(), String(got || 0), String(paid || 0), end ? 1 : 0, st, r.h, r.st)) return;
  const tk = isB(r) && await (st === "late" ? owe(db, r.a, r.n) : end ? run(db, "UPDATE ba_tk SET st='used' WHERE a=? AND n=? AND st<>'used'", r.a, r.n).then(() => "") : Promise.resolve("")).catch(() => ""); // 没发的：有取消单就让下一声闹钟替他把序号占掉，钱包不会卡。别的结果都是这个序号已经用掉了：取消单跟着作废
  if (tk) await run(db, "UPDATE ba_tx SET paid=? WHERE h=?", tk, r.h).catch(() => {});
  if (say && env.TEAM_KV) await pushInbox(env.TEAM_KV, r.a, "sys", say({ ...r, got: got || 0, paid: paid || 0, tk }), isB(r) ? BLINK : LINK, "ba" + st + r.h.slice(2, 18)).catch(() => {});
}
const paidOut = (logs, a) => logs.reduce((s, l) => { const tp = l.topics || []; return low(l.address) === LGNS && tp[0] === XFER && tp.length === 3 && low(tp[2]).slice(-40) === a.slice(2) ? s + W(l.data) : s; }, 0n); // 这些链上记录里，打给他的 LGNS 一共多少
// 这笔销毁现在放出去，是不是必定失败。不靠自己以为的开放时间，当场问官方合约：两个以上节点说不行、没有一个说行，才算（没问到的当「说不准」，不放）
async function dud(r) {
  const d = Date.now() % DAY;
  if (d >= OPEN - 60e3 && d < OPEN) return false; // 马上就开：现在问是不行，等它上链就行了
  // 问两遍：照最新区块问一遍，把钟往后拨 5 秒再问一遍，两遍都说不行才算。最新区块比真时间慢一两秒，11:59:00 刚过的时候它还停在 11:58:59，只问一遍会以为还没开，放出去就真的烧了（约的可是明天）
  const q = [{ from: r.a, to: LEDGER, data: "0x" + r.call, gas: r.gas }, "latest"], t = pack([["eth_call", q], ["eth_call", [...q, {}, { time: "0x" + (Math.ceil(Date.now() / 1000) + 5).toString(16) }]]]);
  const A = (await Promise.all(RPCS.map((u) => ask(u, t, 2500).then((j) => unpack(j, 2), () => null)))).filter(Boolean);
  return !A.some((x) => x.some(val)) && A.filter((x) => x.length === 2 && x.every((y) => y && y.error && !busy(y))).length > 1;
}
// 新来的一笔序号排在后面：前面压着的（或者取消过、到期了，但钱包还当它在排队的）先放出去占掉序号，不然新的这笔永远上不了链
// 销毁的有取消单就用取消单占掉序号，几乎不花钱；没有的（2027-01-01 以前约的），只有还压着、离开场一分钟以上、而且现在放必定失败的才把它自己放出去。最后一分钟的不动，到点照常发，他的新交易跟在后面一起上链
// 正约着的那一单作废 + 它的取消单记成「该用了」：写在一起，要么都成、要么都不成。只成一半的话，那个序号就永远没人去占了
const give = async (db, r, fee, why) => {
  const now = Date.now(), R = await db.batch([
    db.prepare("UPDATE ba_tx SET st='void', why=?, t2=?, paid=?, raw=CASE WHEN ?='up' THEN raw ELSE '' END WHERE h=? AND st='held'" + LOCK).bind(why, now, fee, why, r.h), // 换新价的先留着签名：没换成要还给他
    db.prepare("UPDATE ba_tk SET st='owed', t=? WHERE a=? AND n=? AND st<>'used' AND EXISTS (SELECT 1 FROM ba_tx WHERE h=? AND st='void')").bind(now, r.a, r.n, r.h),
  ]);
  return !!(R[0].meta || {}).changes;
};
async function clear(ctx, db, x, why = "gap") { // why：为什么提前放。gap 他发了别的交易，up 他点了「加价重约」。返回：只动了取消单的，清完以后下一笔该是第几号
  const [L, K] = (await db.batch([
    db.prepare("SELECT * FROM ba_tx WHERE a=? AND n<? AND raw<>'' AND (st='held' OR st IN ('drop','late') AND (call='" + B500 + "' OR NOT EXISTS (SELECT 1 FROM ba_tk WHERE ba_tk.a=ba_tx.a AND ba_tk.n=ba_tx.n))) ORDER BY n, t").bind(x.a, x.n),
    db.prepare("SELECT n, fee FROM ba_tk WHERE a=? AND n<? AND st<>'used' AND NOT EXISTS (SELECT 1 FROM ba_tx WHERE ba_tx.a=ba_tk.a AND ba_tx.n=ba_tk.n AND ba_tx.st='sent')").bind(x.a, x.n), // 到点已经发出去、还在等结果的：它那张取消单绝不碰
  ])).map((r) => r.results || []), go = [];
  if (!L.length && !K.length) return;
  let c = await nonceOf(x.a), again = false;
  const up = why === "up", k = K.find((y) => y.n === c), more = K.filter((y) => y.n > c), held = (n) => L.find((r) => r.n === n && r.st === "held"); // more：前面那一号还没上链，轮不到的（刚换的新价、有的钱包把没发出去的取消单也算一号）
  // 取消单记成「该用了」。那个序号上还约着的，同时作废；名单锁死的那几分钟、开场前最后一分钟的不动，到点照发
  const use = async (y, r) => r ? isB(r) && r.until - Date.now() > 60e3 && await give(db, r, y.fee, why) : !!await owe(db, x.a, y.n);
  const tell = (y, r) => { if (r && !up && ctx.env.TEAM_KV) ctx.waitUntil(pushInbox(ctx.env.TEAM_KV, r.a, "sys", SAYB.void({ paid: y.fee }), BLINK, "bavoid" + r.h.slice(2, 18)).catch(() => {})); };
  if (k) {
    const r = held(c);
    if (await use(k, r)) {
      let ok = await punch(ctx, db, x.a);
      if (!ok && r && up) { // 换新价的，没有一个节点收下：新的那一单不收，老的原样还给他，到点照发。就这一会儿里闹钟已经替他发掉了的，不还
        const back = await db.batch([db.prepare("UPDATE ba_tx SET st='held', why='', paid='0' WHERE h=? AND st='void' AND raw<>'' AND EXISTS (SELECT 1 FROM ba_tk WHERE ba_tk.a=ba_tx.a AND ba_tk.n=ba_tx.n AND ba_tk.st='owed')").bind(r.h), db.prepare("UPDATE ba_tk SET st='keep' WHERE a=? AND n=? AND st='owed'").bind(x.a, c)]);
        ok = !(back[0].meta || {}).changes;
      }
      if (ok && r && up) await run(db, "UPDATE ba_tx SET raw='' WHERE h=? AND st='void'", r.h);
      if (ok) c++; else again = !up; // 他发了别的交易的，不还：他那一笔已经排在后头了，还回去就得等到开场才通。过几秒再试，再不行闹钟每分钟试
      if (ok || !up) tell(k, r);
    }
  }
  for (const r of new Map(L.filter((r) => r.n >= c).map((r) => [r.n, r])).values()) { // 同一个序号约过两回的，只看后约的那一笔：它要是不能放，也绝不拿以前作废的那笔去占
    if (isB(r)) { // 前面还缺号的不放：会在节点里排着队，哪天补上哪天就上链了。放以前先在库里占住：他正好在取消的，以取消为准
      if (r.n !== c || r.st !== "held" || K.some((y) => y.n === r.n) || r.until - Date.now() <= 60e3 || !await dud(r)) continue; // 有取消单的，上面已经试过了
      if (!await run(db, "UPDATE ba_tx SET st='sent', why=?, t2=? WHERE h=? AND st='held'" + LOCK, why, Date.now(), r.h)) continue;
    }
    go.push(r); if (r.n === c) c++;
  }
  for (const y of more) { const r = held(y.n); if (up && r || !await use(y, r)) continue; again = true; tell(y, r); } // 前面那一号上了链，才轮到它们
  if (again) ctx.waitUntil(sleep(4000).then(() => punch(ctx, db, x.a)).catch(() => {})); // 过几秒发一遍，没发成的闹钟接着发
  if (!go.length) return c;
  const { r, rest } = await cast(go.map((y) => y.raw), 3000); ctx.waitUntil(rest);
  for (let i = 0; i < go.length; i++) {
    if (r[i] === true && !isB(go[i])) await run(db, "UPDATE ba_tx SET st='sent', why='gap', t2=? WHERE h=? AND st=?", Date.now(), go[i].h, go[i].st);
    if (r[i] !== true && isB(go[i])) await run(db, "UPDATE ba_tx SET st='held', why='' WHERE h=? AND st='sent' AND why=?", go[i].h, why); // 没有一个节点收下：还给他留着，到点照发
  }
}
// 销毁的开场前 20 秒到后 10 分钟（和 shut 一样）名单锁死：取消、换掉、换钱包、被别的交易顶掉，都要在「真正写进库的那一刻」再看一次表。只在请求进来时看一次不够：库慢几秒，就会晚过抄名单那一刻。
// 开场后也锁着：库卡住的时候，发出去了可能没记上「已发」，这时候放他取消，就会一边说没花钱、一边已经烧了
const LOCK = " AND NOT (call='" + B500 + "' AND until BETWEEN (strftime('%s','now')-600)*1000 AND (strftime('%s','now')+20)*1000)";
// 约着销毁的，又发了别的交易：预约只能提前放出去给它让路，必定失败，白扣一笔矿工费（2026-12-31 有 24 个钱包这样白扣了 58 次；出价高了，扣得也多）。多半是忘了自己约着，所以每个预约第一次先不收、说清楚；过几秒再发一次就放行，绝不把他的钱包锁死
// 取消、加速那一笔的（序号和预约一样）不拦；开场前最后一分钟的不拦（不会提前放）；库没答上来的也不拦。返回要告诉他的话，不用拦的返回空
async function warn(ctx, db, x) {
  const r = (await all(db, "SELECT h, a, n, until, fee, gas FROM ba_tx WHERE a=? AND n<? AND st='held' AND call=?", x.a, x.n, B500))[0], now = Date.now(), k = r && "y:" + r.h;
  if (!r || r.until - now <= 60e3 || (await all(db, "SELECT n FROM ba_tk WHERE a=? AND n=? AND st<>'used'", x.a, r.n)).length) return ""; // 有取消单的：让路几乎不花钱，不拦
  const w = (await all(db, "SELECT t FROM ba_kv WHERE k=?", k))[0], d = now % DAY;
  if (w && now - w.t > 5e3) return "";
  const cost = num(BigInt(r.fee) / BigInt(r.gas) * (d >= OPEN && d < 16 * HOUR ? 167000n : 74000n), 18, 1, 1); // 当天开着的时候失败一次用 16.7 万 Gas，没开的时候 7.4 万
  if (!w) {
    await put(db, k, "1");
    x.say.push(() => pushInbox(ctx.env.TEAM_KV, r.a, "sys", "刚才那笔交易，我们先没替你发出去\n你约着 " + md(r.until) + " 的 LGNS 销毁自动抢。这时候发别的交易，预约会提前作废，还白扣约 " + cost + " DAI 矿工费。\n还想抢：先别发，等 11:59 抢完再发。\n一定要现在发：回钱包里再发一次，就会放行。", BLINK, "bawarn" + r.h.slice(2, 18)));
  }
  return "还没发出去：你约着 " + md(r.until) + " 的 LGNS 销毁，现在发别的交易，预约会作废、白扣约 " + cost + " DAI。一定要发，过 10 秒再发一次。(Not sent: you have a burn reservation. Send again in 10 seconds to confirm.)";
}
// 有的钱包会一直记着约销毁时的高价：约完再发平常的交易，也照那个价扣（2026-12-30 到 01-01，25 个钱包这样发了 67 笔，多花 58.7 DAI，一笔最多 3.5；提价以后还要贵四倍）。第一次先不收，请他改回来；过几秒照样再发就放行，十分钟里不再拦
// 只管约过销毁、价格和约的时候差不多的。去抢的（两种销毁、官方债券池、整点前后两分钟）、给自己转账的（钱包自己的「取消交易」就是这样）都不拦。返回 [单独说的话, 接在 warn 后面说的话]
async function dear(ctx, db, x) {
  const now = Date.now(), s = now % HOUR, g = x.price / 10n ** 9n;
  if (g < 1000n || x.to === x.a || x.to === LEDGER || x.to === FIX || x.data.startsWith("4c6946b8") || s < 120e3 || s > HOUR - 120e3) return null;
  const L = await all(db, "SELECT fee, gas FROM ba_tx WHERE a=? AND call=? ORDER BY t DESC LIMIT 20", x.a, B500);
  if (!L.some((r) => { const p = BigInt(r.fee) / (BigInt(r.gas) || 1n); return x.price * 10n >= p * 8n && x.price * 10n <= p * 13n; })) return null;
  const k = "y:" + x.a, w = (await all(db, "SELECT t FROM ba_kv WHERE k=?", k))[0], old = !w || now - w.t >= 600e3;
  if (!old && now - w.t > 5e3) return null;
  const say = "这一笔的矿工费价格是 " + g + "，平常 12 就够，照这样最多扣 " + num(x.gas * x.price, 18, 1, 1) + " DAI。多半是钱包还记着约销毁时的价";
  if (old) {
    await put(db, k, "1");
    x.say.push(() => pushInbox(ctx.env.TEAM_KV, x.a, "sys", "刚才那笔交易，我们先没替你发出去\n" + say + "。\n改法：回钱包里再发一次，确认以前点开矿工费，别用「自定义」，选推荐的那一档。\n一定要照这个价发：再发一次就会放行。", BLINK, "badear" + x.h.slice(2, 18)));
  }
  return ["还没发出去：" + say + "，点开矿工费，改回推荐的那一档再发。一定要照这个价发，过 10 秒再发一次。(Not sent: the gas price is far above normal. Lower it, or send again in 10 seconds to confirm.)", say + "，先点开矿工费，改回推荐的那一档。"];
}
// 平常的交易：马上转发。返回 { h } 或 { e }
export async function forward(ctx, db, raw, x) {
  const mine = db && x && x.chain === 6714; // 他在别的链上发过的交易是公开的，谁都能拿来问我们：不是这条链的，不算他「又发了别的交易」
  const poor = !!mine && x.tip < TIP_MIN; // 出价低于官方的门槛，多半不收
  if (mine && !poor) {
    x.say = []; // 要发的站内信先记着，真的没替他发才发：库慢的时候提醒会超时，交易已经照发了，再说「没发」，他会重复发一遍
    const [w, d] = await Promise.all([soon(warn(ctx, db, x), 3000).catch(() => ""), soon(dear(ctx, db, x), 3000).catch(() => null)]); // 两样都要说的一次说完，别让他发三次
    if (w || d) { if (ctx.env.TEAM_KV) x.say.forEach((f) => ctx.waitUntil(f().catch(() => {}))); return no(w && d ? w.replace("(Not", d[1] + "(Not") : w || d[0]); }
  }
  // 这个序号他自己要用了：取消单先作废，闹钟绝不能再拿它把他这一笔顶掉。节点不收他这一笔的，再原样还回去
  const was = mine ? await soon(db.batch([db.prepare("SELECT st FROM ba_tk WHERE a=? AND n=? AND st<>'used'").bind(x.a, x.n), db.prepare("UPDATE ba_tk SET st='used' WHERE a=? AND n=? AND st<>'used'").bind(x.a, x.n)]), 2500).then((R) => (R[0].results || [])[0], () => null) : null;
  // 先问官方的四个，官方收了才算数。我们自己的节点多低的价都收，可那样上不了链：只有它收下的，钱包就一直「确认中」，后面的全卡住，「取消交易」也没用（2027-01-01 查出来两个客户）
  let { r, rest } = await cast([raw], 5000, OFF);
  if (r[0] === MUTE) ({ r, rest } = await cast([raw], 0, [NODE_RPC])); // 官方一个都没答上来：先放自己的节点，由它传出去
  else if (r[0] === true) ctx.waitUntil(cast([raw], 0, [NODE_RPC]).then((q) => q.rest));
  ctx.waitUntil(rest);
  if (r[0] !== true) {
    if (was) await run(db, "UPDATE ba_tk SET st=? WHERE a=? AND n=? AND st='used'", was.st, x.a, x.n).catch(() => {});
    if (!poor) return { e: r[0] };
    if (ctx.env.TEAM_KV) ctx.waitUntil(pushInbox(ctx.env.TEAM_KV, x.a, "sys", "刚才那笔交易没发出去，没扣钱\n矿工费太低，节点不收。\n回钱包里再发一次：确认以前点开矿工费，选推荐的那一档（12 或者更高）。", "", "balow" + x.a.slice(2, 12) + Math.floor(Date.now() / HOUR)).catch(() => {})); // 钱包只会说「RPC 错误」，看不到原因。一个小时最多说一次
    return no("还没发出去，没扣钱：矿工费太低，节点不收。点开矿工费，改回推荐的那一档再发。(" + r[0].message + ")");
  }
  if (mine) ctx.waitUntil(clear(ctx, db, x).catch(() => sleep(4000).then(() => clear(ctx, db, x))).catch(() => {})); // 节点收下他的了，才替他把前面压着的清掉：他的先排着，前面一通就走。先清再发的话，他的没被收下，预约就白白作废了
  if (mine) ctx.waitUntil(all(db, "SELECT * FROM ba_tx WHERE a=? AND n=? AND st='held'", x.a, x.n).then((L) => Promise.all(L.filter((y) => !isB(y) || y.until - Date.now() > 20e3).map((y) => turn(ctx.env, db, y, "void", 0, 0, LOCK)))).catch(() => {})); // 销毁的到了开场那一会儿，两笔谁先上链说不准：等链上结果出来再说，不抢着报「作废了、没花钱」
  return { h: x ? x.h : "0x" + toHex(keccak256(Uint8Array.from(raw.slice(2).match(/../g), (y) => parseInt(y, 16)))) };
}
// ---------- 取消单 ----------
// 约销毁以前，客户先签一笔「给自己转 0 个 DAI」（末尾 "ailgns-spare"），和预约同一个序号，存着不发。他要取消、中途发了别的交易、换新价、这一场没发成，就用它把序号占掉：
// 不用把 500 LGNS 那一笔提前放出去（白扣 1.7～3.8 DAI），钱包也不会还当预约在排队、后面发的全卡住。2026-12-30 到 2027-01-01，客户为这几样白扣了 100 多 DAI，三十多个钱包卡住过
// 收下了也回绝钱包，照实说「没发」：钱包就不算它用掉了序号，接着签的预约还是同一个序号（那几天 129 个被拒收过的钱包，后来都是用同一个序号约上的）
// 它顶多用掉一个序号，谁拿到都动不了客户的币。一张只用一次；那个序号上已经有别的交易了就绝不再发，免得把客户自己的交易顶掉
// 状态：keep 存着 / owed 该用了，还没有节点收下（闹钟每分钟再试，一小时为止）/ used 用掉了、用不着了
const SPARE = "61696c676e732d7370617265";
export const sparing = (x) => !!x && x.chain === 6714 && x.to === x.a && x.value === 0n && x.data.startsWith(SPARE) && (x.data.length === SPARE.length || x.data.length === SPARE.length + 8); // 末尾 4 个字节是页面随手写的暗号：页面靠它认出「就是刚才签的这一张」
const owe = async (db, a, n) => { const [R] = await db.batch([db.prepare("SELECT fee FROM ba_tk WHERE a=? AND n=? AND st<>'used'").bind(a, n), db.prepare("UPDATE ba_tk SET st='owed', t=? WHERE a=? AND n=? AND st<>'used'").bind(Date.now(), a, n)]); return ((R.results || [])[0] || {}).fee || ""; }; // 返回用掉它要扣多少（wei）；没有取消单是空的
const top = (A, i) => Math.max(-1, ...A.map((x) => { const n = parseInt(val(x && x[i]), 16); return n >= 0 ? n : -1; })); // 几个节点答的同一问，取最大的（慢一拍的节点答的是旧数）；都没答上来是 -1
const SEQ = (a) => [["eth_getTransactionCount", [a, "latest"]], ["eth_getTransactionCount", [a, "pending"]]];
export async function spare(ctx, db, raw, x, tp) { // tp：TP 签好、页面交上来的
  let owed = false;
  const wait = "please try again in a minute, nothing was sent", why = !db ? wait : await (async () => {
    if (x.gas < (x.data.length > SPARE.length ? 21640n : 21480n) || x.gas > 1000000n || x.tip < TIP_MIN || x.tip > x.price || x.price * (x.gas > 300000n ? x.gas : 300000n) > FEE_MAXB) return "the miner fee of this cancel ticket is not right, nothing was sent"; // 钱包记着约销毁时的高价的，照收，和销毁那一笔一个上限：用得上才扣，多半几毛
    if (!(await gate(db, new URL(ctx.request.url).origin, x.a)).no) return "a Genesis .ailgns name must be the primary name of this wallet, nothing was sent";
    const had = (await all(db, "SELECT n, call FROM ba_tx WHERE a=? AND st='held'", x.a))[0], old = had && isB(had) ? had : null;
    if (had && !old) return "cancel the current reservation first, nothing was sent"; // 正约着债券自动领：别为了一张取消单把它提前放掉
    // old：正约着，又来签取消单的：他在「加价重约」，老的那一单先不动，等新的那一笔来了再换
    const next = tp && (await all(db, "SELECT n FROM ba_tk WHERE a=? AND n=? AND st<>'used'", x.a, x.n - 1)).length; // 前一号也是我们存着、没发过的取消单：这个钱包把没发出去的也算一号
    if (!old) await clear(ctx, db, x); // 以前取消过的债券预约还占着序号的，先放掉，和约的时候一样
    const A = await Promise.all(RPCS.map((u) => askMany(u, SEQ(x.a), 2500))), c = top(A, 0), p = top(A, 1);
    if (c >= 0 && x.n < c) return "nonce too low";
    const far = c < 0 || p < 0 ? wait : (old && old.n === c ? x.n > c + 1 : x.n !== Math.max(c, p)) ? "an earlier transaction of this wallet is not on chain yet, nothing was sent" : "";
    if (far && !next) return far; // next：前一张刚替他发掉、节点还没看见的，或者还没有节点收下的。这一张丢了就缺一号，他的钱包从此卡住：记成「该用了」，前一张上了链，闹钟接着发
    await run(db, "INSERT INTO ba_tk (a,n,raw,fee,st,t,tag) VALUES (?,?,?,?,?,?,?) ON CONFLICT(a,n) DO UPDATE SET raw=excluded.raw, fee=excluded.fee, st=excluded.st, t=excluded.t, tag=excluded.tag WHERE ba_tk.raw<>excluded.raw", x.a, x.n, raw, String(21640n * x.price), far ? "owed" : "keep", Date.now(), x.data.slice(SPARE.length));
    owed = !!far;
    return far;
  })().catch(() => wait);
  if (why && db) await put(db, "n:" + x.a, why + "|" + x.gas + "|" + x.tip / 10n ** 9n).catch(() => {});
  return { ...no(why || "取消单存好了，没有发出去，这是正常的，回到页面等第 2 次确认 (saved as your cancel ticket, nothing was sent)"), saved: !why, owed };
}
// TP 钱包（站长 2027-01-01：「你增加tp钱包」）：不换节点，只请它签名，签好的由页面交上来。这里只收取消单和预约，绝不转发：签的不是我们请他签的、不是页面上那个钱包签的，一律不收
// 真手机还没见过它的脾气，所以页面每次先拿取消单试它：b.n = 上一张是第几号（头一张是 -1）。回 { n 第几号, h 收下了, out 它自己发出去了, e 没收的原因 }
// b.log：TP 没照规矩来的时候，页面把它怎么答的记在这里（ba_kv 的 t:<钱包>，留 30 天，最多 300 个），好知道真手机上出了什么事。签名那样的长串不留
const COUNTS = "this wallet counts unsent transactions, nothing was sent";
export async function handin(ctx, db, b) {
  const a = low(b.a), raw = String(b.raw || "");
  if (!isAddr(a)) return { e: "a" };
  if (b.log) { await run(db, "INSERT INTO ba_kv (k,v,t) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM ba_kv WHERE substr(k,1,2)='t:')<300 ON CONFLICT(k) DO UPDATE SET v=excluded.v, t=excluded.t", "t:" + a, String(b.log).replace(/[0-9a-f]{40,}/gi, "…").slice(0, 160), Date.now()); return { ok: 1 }; }
  const x = /^0x([0-9a-f]{2}){80,1000}$/i.test(raw) ? parse(raw) : null, t = sparing(x);
  if (!x || x.a !== a || !t && !booking(x)) return { e: "not the transaction we asked for, nothing was sent" };
  if (!t) { // 预约：要和刚签的那张取消单同一个序号。往后跳了的，是它把没发出去的也算一号：收下了，客户后面发的会一直卡到开场。序号对、取消单没了的（中间发过别的交易），从头来一遍就好
    if (!(await all(db, "SELECT n FROM ba_tk WHERE a=? AND n=? AND st='keep'", a, x.n)).length) {
      const A = await Promise.all(RPCS.map((u) => askMany(u, SEQ(a), 2500))), c = top(A, 0), p = top(A, 1);
      return { n: x.n, e: c < 0 || p < 0 || c >= x.n && p <= c ? "please try again in a minute, nothing was sent" : p >= x.n ? "an earlier transaction of this wallet is not on chain yet, nothing was sent" : COUNTS }; // 他自己刚发了一笔、还没上链的，序号也会往后一个：不是 TP 不行
    }
    const r = await hold(ctx, db, raw, x);
    return r.e ? { n: x.n, e: r.e.message } : { n: x.n, h: r.h };
  }
  const r = await spare(ctx, db, raw, x, true);
  if ((r.saved || r.owed) && b.n >= 0 && x.n !== b.n) { // 前面那一张先发掉，等它上了链，这一张也发掉：它数到第几号，链上就到第几号，钱包不会卡
    const held = () => all(db, "SELECT h FROM ba_tx WHERE a=? AND st='held'", a), had = (await held()).length;
    await clear(ctx, db, x); // 正约着的（在欧易里约的老价单，到这里来点「加价重约」）占着前面那一号：跟着作废，不然前一张发不出去，他的 TP 就卡住了
    await owe(db, a, x.n);
    for (let i = 0; i < 4 && !await punch(ctx, db, a); i++) await sleep(1200);
    return { n: x.n, e: COUNTS, gone: had && !(await held()).length ? 1 : 0, paid: String((await all(db, "SELECT fee FROM ba_tk WHERE a=? AND n>=? AND n<=?", a, b.n, x.n)).reduce((s, y) => s + BigInt(y.fee), 0n)) };
  }
  if (r.saved) await sleep(2500); // 等两秒半再看：它要是自己发出去了，链上的序号会往前走，或者有节点见过这一笔。没收下的马上看：多半就是因为它抢先发了，序号对不上
  const A = await Promise.all(RPCS.map((u) => askMany(u, [...SEQ(a), ["eth_getTransactionByHash", [x.h]]], 3000))), c = top(A, 0), p = top(A, 1);
  if (A.some((y) => val(y && y[2])) || r.saved && (c > x.n || p > x.n)) {
    await run(db, "UPDATE ba_tk SET st='used' WHERE a=? AND n=?", a, x.n); // 它自己发出去了，这张取消单就用掉了
    return { n: x.n, out: 1, e: "sent", paid: String(21640n * x.price) };
  }
  return !r.saved ? { n: x.n, e: r.e.message } : c < 0 || p < 0 ? { n: x.n, e: "please try again in a minute, nothing was sent" } : { n: x.n, h: x.h, paid: String(21640n * x.price) };
}
// 把该用的取消单发出去，a：只管这个钱包的。返回 true = 都有着落了（发出去了，或者那个序号已经有别的交易占着）
async function punch(ctx, db, a) {
  const me = a ? " AND a=?" : "", B = [Date.now() - HOUR, ...(a ? [a] : [])], L = await all(db, "SELECT a, n, raw FROM ba_tk WHERE st='owed' AND t>?" + me + " ORDER BY RANDOM() LIMIT 150", ...B), end = [];
  if (!L.length) return true;
  const Q = L.flatMap((r) => SEQ(r.a)), A = await Promise.all(RPCS.map((u) => askMany(u, Q, 3000)));
  let go = L.filter((r, i) => { const c = top(A, 2 * i), p = top(A, 2 * i + 1); if (c > r.n || p > r.n) end.push(r); return c === r.n && p >= 0 && p <= r.n; }), now = new Map();
  if (end.length < L.length) {
    now = new Map((await all(db, "SELECT a, n, st FROM ba_tk WHERE st<>'keep' AND t>? AND (st='used' OR NOT EXISTS (SELECT 1 FROM ba_tx WHERE ba_tx.a=ba_tk.a AND ba_tx.n=ba_tk.n AND ba_tx.st IN ('held','sent')))" + me, ...B)).map((r) => [r.a + r.n, r.st])); // 问节点的这一两秒里，客户自己又用这个序号发了交易的、又约上了的、别的闹钟已经替他发掉的：都不再发
    go = go.filter((r) => now.get(r.a + r.n) === "owed");
    const { r, rest } = go.length ? await cast(go.map((y) => y.raw), 3000) : { r: [], rest: null };
    if (rest) ctx.waitUntil(rest);
    go.forEach((y, i) => { if (r[i] === true || /nonce too low|replacement transaction underpriced/i.test((r[i] && r[i].message) || "")) end.push(y); });
  }
  if (end.length) await db.batch(end.map((y) => db.prepare("UPDATE ba_tk SET st='used' WHERE a=? AND n=? AND st='owed'").bind(y.a, y.n)));
  return L.every((r) => end.includes(r) || now.get(r.a + r.n) === "used");
}
// 带记号的：合格就压着；不合格直接拒绝，绝不发出去（拒绝了不花钱，客户在页面上再点一次就行）。为什么拒的记一笔：有的钱包不把原因告诉客户，页面来问的时候替它说
export async function hold(ctx, db, raw, x) {
  const r = await take(ctx, db, raw, x);
  if (r.e && db && x) await put(db, "n:" + x.a, r.e.message + "|" + x.gas + "|" + x.tip / 10n ** 9n).catch(() => {});
  return r;
}
async function take(ctx, db, raw, x) {
  const k = booking(x), now = Date.now();
  if (!k || x.gas < 21000n || x.tip < TIP_MIN && !k.burn || x.tip > x.price) return no("this reservation is not valid, nothing was sent");
  if (x.gas * x.price > (k.burn ? FEE_MAXB : FEE_MAX)) return no("the miner fee is too high, nothing was sent");
  if (k.burn && x.tip < TIP_BURN || x.tip < k.want) return no("the miner fee is too low, nothing was sent");
  if (x.gas < (k.need || (k.burn ? 270000n : 0n))) return no("the gas limit is too low, nothing was sent");
  if (!db) return no("please try again in a minute, nothing was sent");
  try {
    if ((await all(db, "SELECT h FROM ba_tx WHERE h=?", x.h)).length) return { h: x.h }; // 钱包自己会重发同一笔：不管现在什么状态，都不重新压、也不发
    const late = () => k.until < Date.now() + (k.burn ? 20e3 : 0); // 销毁的：离开场不到 20 秒就不收了
    if (late()) return no("this reservation has expired, nothing was sent");
    if (k.burn && k.until > now + DAY + 60e3) return no("this reservation is not valid, nothing was sent"); // 只约最近的那一场
    const old = (await all(db, "SELECT h, n, until, fee, gas, (SELECT fee FROM ba_tk WHERE ba_tk.a=ba_tx.a AND ba_tk.n=ba_tx.n AND ba_tk.st<>'used') AS tk, (SELECT 1 FROM ba_tk WHERE ba_tk.a=ba_tx.a AND ba_tk.n=ba_tx.n+1 AND ba_tk.st<>'used') AS tk2 FROM ba_tx WHERE a=? AND st='held' AND call=?", x.a, B500))[0], up = !!old && k.up && (x.n === old.n + 1 || x.n === old.n + 2 && !!old.tk2); // up：他点的是「加价重约」，钱包给了下一个序号（把刚签的取消单也算一号的，再往后一个）。老的那一单要先放掉占住序号，新的才上得了链
    if (up && x.tip * BigInt(old.gas) * 10n <= BigInt(old.fee) * 11n) return no("this wallet already has a reservation at this price, nothing was sent"); // 两个页面各点了一次「加价重约」：第一次已经换成新价了，别把刚约好的又放掉
    const stuck = () => old && (old.n !== x.n && !up || Date.now() > old.until - (up ? 120e3 : 20e3));
    if (stuck()) return no("cancel the current reservation first, nothing was sent"); // 正约着销毁：开场前后不许换（可能已经发出去了）；序号对不上的要先取消，不然得把它提前放掉，白扣手续费
    const origin = new URL(ctx.request.url).origin;
    let g = await gate(db, origin, x.a), L = g.no ? await twins(db, x.a, g.no) : [];
    if (L.length) { g = await gate(db, origin, x.a, true); L = g.no ? await twins(db, x.a, g.no) : []; } // 别的钱包也在用这个域名：当场看清楚现在归谁
    if (!g.no) return no("a Genesis .ailgns name must be the primary name of this wallet, nothing was sent");
    if (!k.burn && rest(L) > now) return no("another wallet used this Genesis name within 24 hours, nothing was sent");
    const old1 = L.filter((r) => r.st === "held"), shut1 = () => old1.some((r) => shut(r, Date.now())); // 域名原来在的那个钱包，还约着的
    if (shut1()) return no("please try again in a minute, nothing was sent");
    const line = await all(db, "SELECT call, fee, gas, until FROM ba_tx WHERE st='held' AND a<>? AND " + KIND(k.burn), x.a), weak = cheap({ call: k.call, gas: x.gas, fee: x.gas * x.price }), count = (R) => R.filter((r) => isB(r) === k.burn && r.until > now && cheap(r) === weak).length; // 已经到点、还没看完结果的旧单，不占下一场的名额。低价的单另外数，也最多 400 个：两样加起来正好是一次能发的 800 笔（DUE），谁也挤不掉谁
    if (count(line) - count(old1) >= (k.burn ? BMAX : MAX)) return no("the queue is full, nothing was sent");
    const [c, dai] = k.need ? await handOf(x.a) : [await nonceOf(x.a), -1n];
    if (c < 0) return no("please try again in a minute, nothing was sent");
    if (x.n < c) return no("nonce too low");
    if (up && c !== old.n) return no("an earlier transaction of this wallet is not on chain yet, nothing was sent"); // 老的那一单前面还缺号：放了它也上不了链，两单都落空
    // 钱包会自己把手续费上限放大，放大到比手里的 DAI 还多，收下了到点也发不出去，他白等一天。现在就说，页面记住这个钱包怎么改，再点一次就对了。加价重约的，连老单要扣的那一笔一起算；要先用掉取消单的，也算
    const due = (k.burn && x.n > c ? await all(db, "SELECT fee FROM ba_tk WHERE a=? AND n>=? AND n<? AND st<>'used'", x.a, c, x.n) : []).reduce((s, y) => s + BigInt(y.fee), 0n) + (up && !old.tk ? BigInt(old.fee) / BigInt(old.gas) * (now % DAY >= OPEN && now % DAY < 16 * HOUR ? 167000n : 74000n) : 0n);
    if (dai >= 0n && dai < x.gas * x.price + due) return no("not enough DAI for this miner fee, nothing was sent");
    const at = await clear(ctx, db, x, up ? "up" : "gap");
    if (up && (await all(db, "SELECT h FROM ba_tx WHERE h=? AND st='held'", old.h)).length) return no("please try again in a minute, nothing was sent"); // 没放掉（节点没答上来，或者现在放出去会真的烧掉）：老的原样留着，到点照发
    if (k.burn && !up && at !== x.n) { // 刚用取消单把前面那一号占掉、正好轮到这一笔的不用问。别的都问：一天只有一次机会，前面缺一笔的，到点也上不了链，现在就说。加价重约的也不用问：前面那一笔就是刚刚放掉的老单，节点已经收下了；有的节点慢半拍，问了反而会说缺
      const p = await nextOf(x.a);
      if (p < 0) return no("please try again in a minute, nothing was sent");
      if (x.n > p) return no("an earlier transaction of this wallet is not on chain yet, nothing was sent");
    }
    if (late() || !up && stuck()) return no("this reservation has expired, nothing was sent"); // 上面几步查得慢，已经跨过截止了。加价重约的，老单已经放掉了：只要还没锁名单就收下新的，不能两头落空
    if (shut1()) return no("please try again in a minute, nothing was sent");
    const soonEnough = k.burn ? " AND " + Number(k.until) + ">(strftime('%s','now')+20)*1000" : ""; // 真正写库的那一刻，离开场还有 20 秒以上才算数：新的写不进去，旧的也不能动
    const wipe = "UPDATE ba_tx SET st='drop', why=?, t2=?, raw=CASE WHEN call=? THEN '' ELSE raw END WHERE st='held'" + LOCK + soonEnough + " AND ", one = " NOT EXISTS (SELECT 1 FROM ba_tx WHERE st='held' AND " + SAME + ")"; // one：同一个域名没有别的钱包约着，才往下写。两个钱包掐在同一秒约，也只有一个能写进去
    const R = await db.batch([
      ...old1.map((r) => db.prepare(wipe + "h=?").bind("moved", now, B500, r.h)), // 域名转走了：原来那个钱包的作废
      db.prepare(wipe + "a=? AND" + one).bind("new", now, B500, x.a, x.a, tail(g.no)), // 重新约：旧的作废
      db.prepare("INSERT INTO ba_tx (h,a,n,raw,call,lock,gas,fee,until,st,t,t2) SELECT ?,?,?,?,?,?,?,?,?,'held',?,? WHERE" + one + soonEnough).bind(x.h, x.a, x.n, raw, k.call, k.lock, "0x" + x.gas.toString(16), String(x.gas * x.price), k.burn ? k.until : Math.min(k.until, now + KEEP + HOUR), now, now, x.a, tail(g.no)),
      db.prepare("UPDATE ba_tk SET st='keep' WHERE a=? AND n=? AND st='owed' AND EXISTS (SELECT 1 FROM ba_tx WHERE h=? AND st='held')").bind(x.a, x.n, x.h), // 刚取消过、那张取消单还没用掉，又用同一个序号约上了：归这一单，别再拿去发
    ]);
    for (const [i, r] of old1.entries()) if ((R[i].meta || {}).changes) {
      const tk = isB(r) && await owe(db, r.a, r.n).catch(() => "");
      if (tk) ctx.waitUntil(Promise.all([punch(ctx, db, r.a), run(db, "UPDATE ba_tx SET paid=? WHERE h=?", tk, r.h)]).catch(() => {}));
      if (ctx.env.TEAM_KV) ctx.waitUntil(pushInbox(ctx.env.TEAM_KV, r.a, "sys", (isB(r) ? SAYB : SAY).moved(g.name, tk), isB(r) ? BLINK : LINK, "bamoved" + r.h.slice(2, 18)).catch(() => {}));
    }
    return (R[R.length - 2].meta || {}).changes ? { h: x.h } : no("please try again in a minute, nothing was sent");
  } catch (e) { // 同一笔前后脚交上来两次的，后到的写不进去：先到的已经压着了，别说成「没约上」
    return (await all(db, "SELECT h FROM ba_tx WHERE h=? AND st='held'", x.h).catch(() => [])).length ? { h: x.h } : no("please try again in a minute, nothing was sent");
  }
}

// ---------- 整点放行（债券）----------
// 分两批放。第一批：整点前就试跑好、定好名单，看见 59:59 那个区块马上发，争取进整点第一个区块；第二批：整点的区块出来，看清还剩多少，再放剩下的人。
// 依据（2026-12-30，最近一周 168 场真实记录 + 214 个客户的真实数量）：第一场就领到的从 88% 升到 96%；发出去白付手续费的从 0.4% 变成约 1%，每次几分钱
const LINE = "SELECT * FROM ba_tx WHERE (st='held' AND until>? OR st='sent' AND hr=?) AND " + KIND(false) + " ORDER BY why LIKE 'node:%', t LIMIT 40"; // 谁在排；这一场已经提前发出去的也带上。上一场节点不收的排到最后，别老占着前面；一上点就到期的不算
// 第一批放谁：照整点那一刻在链上试跑，能领到的按先来后到，合计不超过 3 万枚（官方把每小时的量调低了，就按它的六成）。一笔就超过的不提前：这时候看不见别人要领多少，大单容易落空，等看清了再说
// 名单只定一次、存下来，几声闹钟都照它发，合计不会超；哪个节点先答全就用哪个的，没试跑成的归第二批
async function pick(db, H) {
  if (Date.now() > H - 3500) return;
  const rows = await all(db, LINE, H + 5000, H), ms = Math.min(6000, H - 3000 - Date.now()), go = []; let sum = 0n;
  if (!rows.length || ms < 500) return;
  const Q = rows.flatMap((r) => [["eth_getTransactionCount", [r.a, "latest"]], ["eth_getBalance", [r.a, "latest"]],
    ["eth_simulateV1", [{ blockStateCalls: [{ blockOverrides: { time: "0x" + (H / 1000).toString(16) }, calls: [{ from: r.a, to: FIX, data: "0x" + r.call, gas: r.gas }] }], validation: false }, "latest"]]]).concat([["eth_call", [{ to: FIX, data: V.cap }, "latest"]]]), t = pack(Q);
  const A = (await Promise.all(RPCS.map((u) => ask(u, t, ms).then((j) => unpack(j, Q.length), () => null)))).filter(Boolean);
  const cap = A.map((x) => W(val(x[Q.length - 1]))).find((v) => v > 0n) || 0n, room = cap * 3n / 5n < ROOM ? cap * 3n / 5n : ROOM;
  rows.forEach((r, i) => {
    for (const x of A) {
      const n = val(x[3 * i]), b = val(x[3 * i + 1]), s = val(x[3 * i + 2]), c = s && s[0] && s[0].calls && s[0].calls[0];
      if (!n || !b || !c || !/^0x[01]$/.test(c.status)) continue;
      const amt = c.status === "0x1" && parseInt(n, 16) === r.n && BigInt(b) >= BigInt(r.fee) ? paidOut(c.logs || [], r.a) : 0n;
      if (amt && sum + amt <= room) { go.push(r.h); sum += amt; }
      return;
    }
  });
  if (go.length && Date.now() < H - 2500) await run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO NOTHING", "e:" + H / HOUR, JSON.stringify({ L: go }), Date.now());
}
// 放第一批。同一笔签名发几遍都只算一笔，几声闹钟谁先看见那个区块谁先发。看见的已经是整点以后的区块，就不摸黑发了，归第二批
// 名单到整点前一秒还没读出来（数据库慢、闹钟来晚了）就不提前了：不能把第二批的时间也耗掉
async function ahead(ctx, db, H, lead) {
  const ms = H - 1000 - Date.now(); if (ms <= 0) return;
  const [v, line] = await soon(Promise.all([all(db, "SELECT v FROM ba_kv WHERE k=?", "e:" + H / HOUR), all(db, LINE, H + 5000, H)]), ms);
  const L = v.length ? JSON.parse(v[0].v).L : [], rows = line.filter((r) => L.includes(r.h));
  if (!rows.length) return;
  await sleep(H - 1100 - Date.now());
  let on = new Set(), end = false; // 一边等区块，一边看谁还压着：刚被他自己别的交易顶掉的、重新约过的、第二批已经定了这一场不放的，不能再放
  const eye = async () => { while (!end) { const y = await all(db, "SELECT h FROM ba_tx WHERE st='held' AND hr<>?", H).catch(() => []); on = new Set(y.map((z) => z.h)); await sleep(150); } };
  eye();
  const x = await race([["eth_getBlockByNumber", ["latest", false]]], (r) => { const b = val(r[0]); return !!b && parseInt(b.timestamp, 16) * 1000 >= H - 1000; }, H + 2000, lead ? 60 : 150);
  end = true;
  const at = Date.now() - H, go = x && at < 2000 && parseInt(val(x[0]).timestamp, 16) * 1000 < H ? rows.filter((r) => on.has(r.h)) : [];
  if (!go.length) return;
  const { r, rest } = await cast(go.map((y) => y.raw), 1500), ok = go.filter((_, i) => r[i] === true); ctx.waitUntil(rest);
  await db.batch(ok.map((y) => db.prepare("UPDATE ba_tx SET st='sent', hr=?, why='', t2=? WHERE h=? AND st IN ('held','drop')").bind(H, Date.now(), y.h))
    .concat(db.prepare("UPDATE ba_kv SET v=json_set(v,'$.at',?,'$.ms',?,'$.ok',?) WHERE k=? AND json_extract(v,'$.at') IS NULL").bind(at, Date.now() - H, ok.length, "e:" + H / HOUR))); // 顺手记下最先送的那一声：什么时候开始送、什么时候有节点收下、收了几笔
}
/// 纯计算：第二批放哪几笔。rows 按先来后到；q[i] = { ok 试跑过没过, amt 能领多少, n 链上序号, bal DAI 余额 }；left = 这一场还剩多少
/// 依据（近 48 场）：最多放剩下的一半，晚一个区块到也还有 44 场装得下。排第一、一个人就超过一半的，单独放他一笔
export function choose(rows, q, left) {
  const room = left / 2n < ROOM ? left / 2n : ROOM, go = [], why = {}; let sum = 0n;
  rows.forEach((r, i) => {
    const y = q[i];
    if (y.n !== r.n) why[r.h] = y.n > r.n ? "used" : "gap";
    else if (y.bal < BigInt(r.fee)) why[r.h] = "gas";
    else if (!y.amt) why[r.h] = "none";
    else if (sum + y.amt <= room && y.ok || !go.length && y.ok && y.amt * 10n <= left * 9n) { go.push(r); sum += y.amt; }
    else why[r.h] = "full";
  });
  return { go, why, sum };
}
// 等到时间不早于整点的第一个区块：额度在这时候刷新
async function firstBlock(H) {
  await sleep(Math.max(0, H - 300 - Date.now()));
  const x = await race([["eth_getBlockByNumber", ["latest", false]]], (r) => { const b = val(r[0]); return !!b && parseInt(b.timestamp, 16) * 1000 >= H; }, H + 4000, 80);
  return x && val(x[0]);
}
const MISS = "UPDATE ba_tx SET tries=tries+1, why=?, hr=? WHERE h=? AND st='held' AND hr<>?"; // 这一场没放：记一次，一场只记一次
async function release(ctx, db, H, lead, first) { // lead：自己服务器那一声闹钟，打头阵；别的都是替补，晚一步。first：自己的、外面的闹钟里各自最先到的那一声，由它定第一批的名单
  if (first) { await sleep(H - 10e3 - Date.now()); await Promise.race([pick(db, H).catch(() => {}), sleep(H - 2500 - Date.now())]); }
  await sleep(H - 2000 - Date.now());
  await Promise.race([ahead(ctx, db, H, lead).catch(() => {}), sleep(H + 2300 - Date.now())]); // 记账卡住、区块迟迟不出来：不陪它等，别耽误第二批
  await sleep(H - 1000 - Date.now()); // 整点前一秒才看还有谁在排：最后十几秒约的也算上
  let rows = await all(db, LINE, H + 5000, H);
  const log = { n: rows.length, sent: 0, k: 1 }, key = "c:" + H / HOUR, todo = () => rows.some((r) => r.st === "held");
  if (todo()) {
    const b = await firstBlock(H);
    if (!lead) { await sleep(700); rows = await all(db, LINE, H + 5000, H); } // 头阵多半已经放过了，重新看一眼还剩谁
    if (!b) log.err = "没等到整点后的区块";
    else while (todo()) {
      const Q = [V.cap, V.used, V.hour].map((data) => ["eth_call", [{ to: FIX, data }, b.number]]);
      for (const r of rows) Q.push(
        ["eth_call", [{ from: r.a, to: FIX, data: "0x" + r.call, gas: r.gas }, b.number]], // 试跑：现在发，领不领得到
        ["eth_call", [{ to: FIX, data: r.call.length > 8 ? V.one + pad(r.a) + r.call.slice(8) : V.total + pad(r.a) }, b.number]],
        ["eth_getTransactionCount", [r.a, b.number]], ["eth_getBalance", [r.a, b.number]]);
      // 有一项答「忙」的先不用，等别的节点答全；半秒还没有更好的，再拿它凑合，不能为了一个人耽误整场
      let odd = null;
      const full = (y) => y.slice(0, 3).every(val) && rows.every((_, i) => y[3 + 4 * i] && y[4 + 4 * i] && val(y[5 + 4 * i]) && val(y[6 + 4 * i]));
      const good = (y) => full(y) && (!y.some(busy) || (odd = odd || { y, t: Date.now() }, Date.now() - odd.t > 500));
      // 读额度的同时：再看一眼谁还压着（刚取消的、又发了别的交易的不能再放）；占住这一场（一场只有一个人能放，谁先占到算谁的）
      const [live, x, own] = await Promise.all([all(db, "SELECT h, st FROM ba_tx WHERE st='held' OR st='sent' AND hr=? UNION ALL SELECT v, 'list' FROM ba_kv WHERE k=?", H, "e:" + H / HOUR).catch(() => null),
        race(Q, good, Date.now() + 3500).then((y) => y || odd && odd.y),
        run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,'',?) ON CONFLICT(k) DO NOTHING", key, Date.now())]), on = new Map((live || []).map((y) => [y.h, y.st]));
      if (!own) { // 别人占着：等他一会儿，他没读到数会让出来，再接着做
        await sleep(800);
        if (Date.now() > H + 7000 || (await all(db, "SELECT k FROM ba_kv WHERE k=?", "r:" + H / HOUR)).length && (await all(db, "SELECT k FROM ba_kv WHERE k=?", key)).length) return { skip: 2 };
        continue;
      }
      if (!x || !live) { log.err = "没读到这一场还剩多少"; await run(db, "DELETE FROM ba_kv WHERE k=?", key); }
      else if (Date.now() > H + 8000) log.err = "太慢了，这一场不发"; // 这时候额度早没了，发出去只会白扣矿工费；再晚客户就能取消了
      else {
        const sec = parseInt(b.timestamp, 16), used = Number(W(val(x[2]))) === Math.floor(sec / 3600) ? W(val(x[1])) : 0n, cap = W(val(x[0])), left = cap > used ? cap - used : 0n;
        const q = new Map(rows.map((r, i) => [r.h, { ok: !!val(x[3 + 4 * i]), amt: W(val(x[4 + 4 * i])), n: on.has(r.h) ? parseInt(val(x[5 + 4 * i]), 16) : -1, bal: W(val(x[6 + 4 * i])), odd: busy(x[4 + 4 * i]) }]));
        // 先留位子，再放别人。要留的有两种：提前发出去、还没上链的（mid）；名单上还没记成「已发」的（E），可能别的闹钟正在发，这里也照发一遍，同一笔发两遍不要紧
        const L = live.filter((y) => y.st === "list").flatMap((y) => JSON.parse(y.h).L), went = (r) => on.get(r.h) === "sent", early = (r) => !went(r) && L.includes(r.h) && q.get(r.h).n === r.n;
        const size = (R) => R.reduce((s, r) => s + (q.get(r.h).odd ? ROOM : q.get(r.h).amt), 0n), spare = (n) => (left > n ? left - n : 0n), pickQ = (R) => R.map((r) => q.get(r.h)); // 节点忙、没读到他能领多少的，按最多的 3 万算
        const mid = size(rows.filter((r) => went(r) && q.get(r.h).n <= r.n)), E = rows.filter(early), O = rows.filter((r) => !went(r) && !early(r));
        const p = choose(E, pickQ(E), spare(mid)), o = choose(O, pickQ(O), spare(mid + size(E)));
        p.go.push(...o.go); p.sum += o.sum; Object.assign(p.why, o.why);
        log.sec = sec - H / 1000; log.left = Number(left / 10n ** 9n);
        if (p.go.length) {
          const { r, rest } = await cast(p.go.map((y) => y.raw), 4000); ctx.waitUntil(rest);
          log.ms = Date.now() - H; log.sum = Number(p.sum / 10n ** 9n);
          await db.batch(p.go.map((y, i) => r[i] === true ? db.prepare("UPDATE ba_tx SET st='sent', hr=?, why='', t2=? WHERE h=? AND st IN ('held','drop')").bind(H, Date.now(), y.h)
            : db.prepare(MISS).bind("node: " + String((r[i] && r[i].message) || "").slice(0, 80), H, y.h, H)));
        }
        log.k = 2;
        const w = Object.entries(p.why); log.why = w.reduce((o, [, v]) => (o[v] = (o[v] || 0) + 1, o), {});
        if (w.length) await db.batch(w.map(([h, v]) => db.prepare(MISS).bind(v, H, h, H)));
      }
      break;
    }
  }
  // 几声闹钟都记：看清了额度、放过第二批的（2）盖掉没活干的（1），再盖掉没做成的（0）。一共发了几笔按库里数，不管是哪一声发的
  const [c, e] = await Promise.all([all(db, "SELECT COUNT(*) AS c FROM ba_tx WHERE hr=? AND st<>'held' AND " + KIND(false), H), all(db, "SELECT v FROM ba_kv WHERE k=?", "e:" + H / HOUR)]);
  log.sent = Number(c[0].c);
  if (log.err) log.k = 0;
  if (e.length) { const { L, ...o } = JSON.parse(e[0].v); log.e = { n: L.length, ...o }; }
  await run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, t=excluded.t WHERE json_extract(ba_kv.v,'$.k')<" + log.k, "r:" + H / HOUR, JSON.stringify(log), Date.now());
  return log;
}
// ---------- 每天 11:59 放行（LGNS 销毁）----------
// 依据（2026-12-30 链上量的）：开场后第 0～3 秒到、够条件的，一笔都没失败；区块冒出来的时间忽早忽晚（差 0.1～2 秒），按钟表掐不准。
// 所以盯住 11:58:59 那个区块，一看见马上发：那一块已经封好了，不会早到；紧接着的就是 11:59:00。0.2 秒内送到节点的，八九成进下一个区块，剩下的进再下一个。
const DUE = "SELECT * FROM ba_tx WHERE st='held' AND call=? AND until=? AND why='' ORDER BY t DESC LIMIT 800"; // 400 个名额，加上以前收下的、不算名额的低价单（2026-12-31 晚上有 261 个）。拿到以后新价的排前面，先试跑他们的。一次最多 800 笔，往外正好 6 条线，见 cast
// 开场前 10 秒先按 11:59:00 试跑一遍：两个以上节点都说「不行」、没有一个说「行」的，这一场不发，省得客户白付手续费；说不准的照样发
// 一个人只问两句：下一笔该是第几号；把钟拨到开场、按他出的价试跑一次（DAI 不够、质押不够，都在这一句里答）。原来问三句、答案又长，334 个人就超过节点一次收的上限，整批没有答案；2026-12-31 拿 140 个真预约加 36 个改坏的比过，五个节点答的和原来一个不差，441 个人 3 秒内答完
// had：闹钟一响抄下来的名单（没抄到的，现在再拿一次）；room 闹钟响的时候还剩多少时间（抄名单花掉的不算，不然闹钟来得晚一点就整个不试了）；「不行」的那几笔也在这里记一份（见 burnOff）
async function tryout(db, H, had) {
  const room = had.room; if (room < 500) return;
  const rows = had.rows = had.rows || await had.get(), time = "0x" + (H / 1000).toString(16), ms = Math.min(7000, room, H - 2700 - Date.now()); // 到点就挂断，有几个答了就按几个算：留出写库的时间，也别占着线耽误后面盯区块
  if (!rows.length || ms < 100) return;
  const Q = rows.flatMap((r) => [["eth_getTransactionCount", [r.a, "latest"]], ["eth_call", [{ from: r.a, to: LEDGER, data: "0x" + r.call, gas: r.gas, gasPrice: "0x" + (BigInt(r.fee) / (BigInt(r.gas) || 1n)).toString(16) }, "latest", {}, { time }]]]);
  const A = await Promise.all(RPCS.map((u) => askMany(u, Q, ms))), out = [];
  let full = true; // 每一单都有两个以上节点说得出行不行，才算整份试过了：没试全的，发之前多等等库里的新名单（别的闹钟可能已经试出来了）
  rows.forEach((r, i) => {
    const v = {}; let c = 0;
    for (const x of A) {
      const n = val(x[2 * i]), y = x[2 * i + 1], m = String((y && y.error && y.error.message) || "");
      const w = n && parseInt(n, 16) < r.n ? "gap" : val(y) ? "ok" : !m || busy(y) ? "" : /insufficient funds/.test(m) ? "gas" : /stake below/.test(m) ? "stake" : /interval not over/.test(m) ? "weeks" : /subtraction overflow|allowance|balance/.test(m) ? "lgns" : "rule";
      if (w) { v[w] = (v[w] || 0) + 1; c++; }
    }
    if (c < 2) full = false;
    const w = Object.keys(v).find((y) => v[y] > 1);
    if (w && !v.ok) { had.bad.add(r.h); out.push(db.prepare("UPDATE ba_tx SET why=? WHERE h=? AND st='held' AND why=''").bind(w, r.h)); }
  });
  had.tried = full;
  if (out.length) await db.batch(out);
}
// 同一笔签名发几遍都只算一笔，所以几声闹钟一起干不用抢：谁先看见那个区块谁先发，坏掉一两个也不耽误
async function burnOff(ctx, db, H, lead, first) { // first：自己的、外面的闹钟里各自最先到的那一声，由它试跑；自己的没来，外面的也会试
  let asks = 0; // 问了还没答的。每一问占着一根往外连的线、又收不回来，一次请求一共只有 6 根：最多压 5 问，总留一根给节点
  const get = () => { asks++; return all(db, DUE, B500, H).then((R) => R.sort((p, q) => cheap(p) - cheap(q))).finally(() => { asks--; }); }, had = { rows: null, bad: new Set(), get, room: Math.min(6800, H - 3200 - Date.now()) }, log = { n: 0, sent: 0 }, sent = new Map();
  if (lead) await soon(get().then((r) => { had.rows = had.rows || r; }), Math.max(0, Math.min(3000, H - 2000 - Date.now()))).catch(() => {}); // 自己的第一声：一响就先抄一份名单在手里，答得慢的，什么时候答什么时候算。名单开场前 20 秒就锁死了（LOCK），早抄晚抄一样
  if (first) { await sleep(H - 10e3 - Date.now()); await Promise.race([tryout(db, H, had).catch(() => {}), sleep(H - 2500 - Date.now())]); }
  await sleep(H - 2000 - Date.now());
  // 再去库里拿一次：试跑说不行的已经划掉了。数据库偶尔会卡十几秒（2026-12-30 23:23 见过一次），所以自己的第一声 0.8 秒没等到，就照手里那份发（去掉试跑说不行的；自己没来得及试跑的，多等一会儿，最多等到开场后 1 秒）；
  // 手里也没有，就接着等、每秒再问一遍，哪一遍先答用哪一遍。别的闹钟不知道试跑说了谁不行，只认库里的
  let rows = null;
  if (!lead) rows = await get();
  else for (let t0 = Date.now(), t = t0; !rows && Date.now() < H + 4000;) {
    if (Date.now() >= t && asks < 5) { t = Date.now() + 1000; get().then((r) => { rows = rows || r; }, () => { t = Math.min(t, Date.now() + 200); }); }
    await sleep(30);
    if (!rows && had.rows && Date.now() - t0 > (had.tried ? 800 : Math.min(3000, H + 1000 - t0))) { rows = had.rows; log.db = 1; }
  }
  if (!rows || Date.now() > H + 4000) { rows = []; log.err = "数据库没答上来"; } // 这时候名额早没了，发了只会让客户白付矿工费
  rows = rows.filter((r) => !had.bad.has(r.h)); // 自己试跑说不行的，库里没来得及划掉也不发
  log.n = rows.length;
  if (rows.length) {
    await sleep(H - 1100 - Date.now());
    const x = await race([["eth_getBlockByNumber", ["latest", false]]], (r) => { const b = val(r[0]); return !!b && parseInt(b.timestamp, 16) * 1000 >= H - 1000; }, H + 4000, lead ? 60 : 150); // 节点开场 4 秒以后才答上来的不发了：名额早没了，发了每人白付一次矿工费。 问得再勤也不能超过一次请求能往外连的总次数
    if (!x) log.err = "没等到开场前的那个区块";
    else {
      log.sec = parseInt(val(x[0]).timestamp, 16) - H / 1000; log.at = Date.now() - H; // -1 = 看见的正是 11:58:59 那一块；at = 这时候开始送
      const why = {};
      for (let go = rows; go.length && Date.now() < H + 10e3;) { // 没有一个节点收下的，隔一会儿再送一次
        const { r, rest } = await cast(go.map((y) => y.raw), 3000); ctx.waitUntil(rest);
        if (log.ms === undefined) log.ms = Date.now() - H;
        go.forEach((y, i) => { if (r[i] === true) sent.set(y.h, Date.now()); else why[y.h] = String((r[i] && r[i].message) || ""); });
        go = go.filter((y) => !sent.has(y.h) && !/nonce too low|insufficient funds/i.test(why[y.h]));
        if (Date.now() > H + 4000) break; // 再晚名额早没了
        if (go.length) await sleep(250);
      }
      log.sent = sent.size;
      // 全部送完再一次记账：库卡着的时候，中途写会占住往外连的线，拖慢补发。没记成也不要紧，看结果时照链上的写
      if (sent.size) await db.batch([...sent].map(([h, t]) => db.prepare("UPDATE ba_tx SET st='sent', hr=?, why='', t2=? WHERE h=? AND st='held'").bind(H, t, h))).catch(() => {});
      const bad = rows.filter((y) => !sent.has(y.h));
      if (bad.length) { log.why = [...new Set(bad.map((y) => (why[y.h] || "").slice(0, 60)))].slice(0, 5); await db.batch(bad.map((y) => db.prepare("UPDATE ba_tx SET why=? WHERE h=? AND st='held'").bind(/insufficient funds/i.test(why[y.h] || "") ? "gas" : "node: " + (why[y.h] || "").slice(0, 80), y.h))).catch(() => {}); }
    }
  }
  await run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO " + (log.sent ? "UPDATE SET v=excluded.v, t=excluded.t WHERE json_extract(ba_kv.v,'$.sent')<" + log.sent : "NOTHING"), "s:" + H / 1000, JSON.stringify(log), Date.now()).catch(() => 0); // 几声闹钟都记，留发出去最多的那一条
  return log;
}
// 看结果：上链了没有、领到多少（销毁的是拿到多少算力）、序号被别的交易用掉没有、到期没有
async function settle(ctx, db) {
  const now = Date.now(), L = await all(db, "SELECT * FROM ba_tx WHERE st IN ('held','sent') ORDER BY (st='sent' OR until<?) DESC, RANDOM() LIMIT 150", now); // 发出去的、到期的先看；还压着的轮着看。一次 150 个：闹钟叫起来的活，回了话以后最多再干 30 秒
  let miss = 0;
  await run(db, "UPDATE ba_tx SET raw='' WHERE raw<>'' AND (st IN ('drop','late') AND t2<? OR st='void' AND t2<? OR st='sent' AND call=? AND until<?)", now - 7 * 24 * HOUR, now - 60e3, B500, now - 60e3); // 销毁的过了那一场，发出去还没结果的也擦：绝不会再发第二次
  if (!L.length) return { n: 0 };
  const Q = L.flatMap((r) => [["eth_getTransactionCount", [r.a, "latest"]], ["eth_getTransactionReceipt", [r.h]], ["eth_getTransactionByHash", [r.h]]]); // 先问序号、再问回执：反过来的话，正好在中间出块，会把刚上链的当成「被别的交易顶掉了」
  const A = await Promise.all(RPCS.map((u) => askMany(u, Q, 6000)));
  const look = async (r, i) => {
    const c = A.map((x) => val(x[3 * i + 1])).find((y) => y && /^0x[01]$/.test(y.status) && Array.isArray(y.logs));
    const gone = A.filter((x) => x[3 * i + 1] && x[3 * i + 1].result === null && val(x[3 * i]) && parseInt(val(x[3 * i]), 16) > r.n).length; // 序号已经用掉、又不是这一笔
    if (c) {
      const got = isB(r) ? c.logs.reduce((s, l) => { const tp = l.topics || []; return low(l.address) === LEDGER && tp[0] === EVT && low(tp[1]).slice(-40) === r.a.slice(2) && /^0x[0-9a-f]{128}$/i.test(l.data) ? s + BigInt("0x" + l.data.slice(66)) : s; }, 0n)
        : paidOut(c.logs, r.a);
      await turn(ctx.env, db, r, c.status === "0x1" ? "done" : "fail", got, W(c.gasUsed) * W(c.effectiveGasPrice));
    } else if (gone > 1) await turn(ctx.env, db, r, "void");
    else if (isB(r) && r.st === "held" && now > r.until && A.some((x) => val(x[3 * i + 2]))) await run(db, "UPDATE ba_tx SET st='sent', hr=until, t2=? WHERE h=? AND st='held'", now, r.h); // 有节点拿着这一笔：发出去过了，是当时库卡着没记上
    else if (r.st === "held" && now > r.until + (isB(r) ? 60e3 : 0) && (!isB(r) || A.some((x) => x[3 * i + 1] && x[3 * i + 1].result === null) && (now > r.until + 600e3 || A.every((x) => x[3 * i + 2] && x[3 * i + 2].result === null)))) { if (isB(r) && (!WHYB[r.why] || r.why === "rule")) miss++; await turn(ctx.env, db, r, "late"); } // 销毁的要有节点亲口说「没有这一笔」，才敢告诉客户没发；还有节点没答上来的，先等着，最多等 10 分钟
    else if (r.st === "sent" && A.filter((x) => val(x[3 * i]) && x[3 * i + 1] && x[3 * i + 1].result === null).length > 1 && now - r.t2 > 60e3) { // 发出去一分钟还没上链、序号也没人用（这条链一秒一个区块）；要两个节点真的说「没有这一笔」，答「忙」的不算
      if (isB(r)) { if (now - r.t2 > 600e3) { await run(db, "UPDATE ba_tx SET why='lost' WHERE h=? AND st='sent'", r.h); await turn(ctx.env, db, { ...r, why: "lost" }, "late"); } } // 销毁的绝不收回来下一场再发：他签的是那一天
      else if (r.why === "gap") await run(db, "UPDATE ba_tx SET st='drop', t2=? WHERE h=? AND st='sent'", now, r.h); // 给别的交易让路的，里面有客户取消过的：不能再排回去
      else if (now > r.until) await turn(ctx.env, db, r, "late");
      else await run(db, "UPDATE ba_tx SET st='held', t2=? WHERE h=? AND st='sent' AND NOT EXISTS (SELECT 1 FROM ba_tx b WHERE b.a=ba_tx.a AND b.st='held')", now, r.h); // 收回来，下一场再发
    }
  };
  // 改状态、发通知，一个人要小半秒（2026-12-31 第一场量的），400 个人排着队写要好几分钟：分 5 路一起写。同一个钱包的总在同一路，通知不会互相盖掉；谁写坏了都不连累别人
  await Promise.all([0, 1, 2, 3, 4].map(async (k) => { for (let i = 0; i < L.length; i++) if (parseInt(L[i].a.slice(-4), 16) % 5 === k) await look(L[i], i).catch(() => {}); }));
  if (miss && ctx.env.TEAM_KV) ctx.waitUntil(alertOwner(ctx.env, ctx.env.TEAM_KV, "bot:burnauto", 3600, "今天 11:59 的 LGNS 销毁，有 " + miss + " 个预约没能替客户发出去。客户没花钱，但错过了这一场。先看代注册机器人还在不在跑、官方节点通不通", BLINK).catch(() => {}));
  return { n: L.length };
}
/// 闹钟响一次。谁都能叫、叫多少次都一样：什么时候放、放哪几笔全由这里按时间和链上数据定
export async function tick(ctx, db) {
  const now = Date.now(), H = nearest(now), near = now >= H - 20e3 && now < H + 3500, ours = fromHK(ctx.request), k = near ? (ours ? "o:" : "p:") + H / HOUR : "settle";
  // 开场那一次：自己服务器来的最多 3 个同时干，外人叫的另外算、最多 2 个，挤不掉自己的；平时 5 秒最多看一次
  const no = near ? Number(((await all(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,'1',?) ON CONFLICT(k) DO UPDATE SET v=CAST(v AS INTEGER)+1 RETURNING v", k, now))[0] || {}).v)
    : await run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,'',?) ON CONFLICT(k) DO UPDATE SET t=excluded.t WHERE ba_kv.t<?", k, now, now - 5000) ? 1 : 9;
  const beat = () => (ours ? soon(put(db, "beat", ""), 1000).catch(() => {}) : 0); // 「闹钟在响」只认自己服务器叫的。先干活再记：库卡着的时候，别让它耽误到点发
  if (no > (ours || !near ? 3 : 2)) { await beat(); return { skip: 1 }; }
  if (near) { const w = await (H % HOUR ? burnOff : release)(ctx, db, H, ours && no === 1, no === 1); await beat(); return w; }
  await beat();
  await run(db, "DELETE FROM ba_kv WHERE substr(k,1,2) IN ('g:','o:','p:','c:','e:','n:','y:') AND t<? OR substr(k,1,2) IN ('r:','s:','t:') AND t<?", now - 3 * DAY, now - 30 * DAY); // g: 要留 3 天：一次预约最多 25 小时，领到以后还要再认 24 小时
  await run(db, "DELETE FROM ba_tk WHERE t<?", now - 8 * DAY);
  // TP 签好取消单就没了下文的（后面那次点了取消、断了网）：有的 TP 把没发出去的也算一号，放着不管，他以后发的全卡住。14 分钟还没约上就替他用掉（页面 10 分钟内接着约还用这一张，最后一次弹窗等 3 分钟）。
  // 签得贵的（钱包记着约的时候的高价）不动：不声不响扣他几毛不合适。暗号改成 7471 = 替他用过一回了：一小时都没发成的，下面会改回去，不再来第二遍
  await run(db, "UPDATE ba_tk SET st='owed', t=?, tag='7471'||substr(tag,5) WHERE st='keep' AND substr(tag,1,4)='7470' AND t<? AND CAST(fee AS REAL)<1e16 AND NOT EXISTS (SELECT 1 FROM ba_tx WHERE ba_tx.a=ba_tk.a AND ba_tx.n=ba_tk.n)", now, now - 14 * 60e3);
  // 取消单一小时都没发成的：不再自己发，留着他下一次发交易的时候用；跟本人说一声还差一步
  for (const r of await all(db, "SELECT a, n FROM ba_tk WHERE st='owed' AND t<? LIMIT 20", now - HOUR)) if (await run(db, "UPDATE ba_tk SET st='keep' WHERE a=? AND n=? AND st='owed'", r.a, r.n)) {
    await run(db, "UPDATE ba_tx SET paid='0' WHERE a=? AND n=? AND st IN ('late','drop','void')", r.a, r.n);
    if (ctx.env.TEAM_KV) await pushInbox(ctx.env.TEAM_KV, r.a, "sys", SAYB.left(), BLINK, "baleft" + r.a.slice(2, 12) + r.n).catch(() => {});
  }
  await punch(ctx, db).catch(() => {});
  return settle(ctx, db);
}

// ---------- 页面 ----------
export async function status(ctx, db, a, g, burn) { // g：要不要顺便查主名字是不是创世域名（只有点了按钮才查，平时打开页面不查）；burn：看销毁的，不写就是看债券的
  const K = KIND(burn), now = Date.now(), [beat, line, sum, runs] = await Promise.all([
    all(db, "SELECT t FROM ba_kv WHERE k='beat'"), all(db, "SELECT a, call, fee, gas, until FROM ba_tx WHERE st='held' ORDER BY t"),
    all(db, "SELECT st, COUNT(*) AS c, SUM(CAST(got AS REAL)) AS g FROM ba_tx WHERE st IN ('done','fail') AND " + K + " GROUP BY st"), all(db, "SELECT k, v FROM ba_kv WHERE k LIKE ? ORDER BY t DESC LIMIT 6", burn ? "s:%" : "r:%")]);
  const held = line.filter((x) => isB(x) === !!burn), late = now - (beat.length ? beat[0].t : 0);
  const out = { now, on: late < 65 * 60e3, n: held.filter((x) => x.until > now && !cheap(x)).length, max: burn ? BMAX : MAX, bid: burn ? BID : 0, sum: sum.map((x) => [x.st, x.c, Math.floor((x.g || 0) / (burn ? 1e18 : 1e9))]), runs: runs.map((x) => [Number(x.k.slice(2)) * (burn ? 1000 : HOUR), JSON.parse(x.v)]) };
  if (line.length && beat.length && late > 3 * HOUR && ctx.env.TEAM_KV) ctx.waitUntil(alertOwner(ctx.env, ctx.env.TEAM_KV, "bot:bondauto", 86400, "债券自动领、LGNS 销毁自动抢的闹钟停了 " + Math.floor(late / HOUR) + " 小时，还有 " + line.length + " 个钱包在排队，没人替他们发。客户不会亏钱，但领不到、抢不到。闹钟是借代注册机器人的动静敲的，先看代注册机器人还在不在跑", LINK).catch(() => {}));
  if (!isAddr(a)) return out;
  const same = async () => { const w = await gate(db, new URL(ctx.request.url).origin, a), L = w.no ? await twins(db, a, w.no) : []; if (!burn && rest(L) > now) w.wait = rest(L); out.n -= L.filter((r) => r.st === "held" && isB(r) === !!burn && r.until > now && !cheap(r)).length; return w; }; // wait：这个创世域名到什么时候才能换到这个钱包用；域名原来那个钱包占着的位子，他一约就空出来，不算
  const [who, m, o, why, T] = await Promise.all([g ? same().catch(() => ({ err: 1 })) : null, all(db, "SELECT h,n,call,until,st,t,t2,hr,tries,why,got,paid,fee,gas FROM ba_tx WHERE a=? AND " + K + " AND NOT (st='drop' AND why='new') ORDER BY t DESC LIMIT 1", a),
    all(db, "SELECT h FROM ba_tx WHERE a=? AND st IN ('held','sent') AND " + KIND(!burn) + " LIMIT 1", a), // o：另一样正约着没有。一个钱包同时只能约一样
    all(db, "SELECT v, t FROM ba_kv WHERE k=? AND t>?", "n:" + a, now - 120e3),
    burn ? all(db, "SELECT n, fee, st, t, tag, raw FROM ba_tk WHERE a=? ORDER BY t DESC LIMIT 5", a) : []]), tk = T.find((y) => y.st === "keep"), z = tk && now - tk.t < 60e3 && parse(tk.raw);
  const w = why.length ? why[0].v.split("|") : null;
  out.no = w ? [w[0], now - why[0].t, Number(w[1]) || 0, Number(w[2]) || 0] : null; // 刚刚拒收过：原因、过了多少毫秒、钱包签的 Gas 上限、出价（gwei）
  out.gate = who; out.pos = held.findIndex((x) => x.a === a) + 1; out.mine = m[0] || null; out.other = o.length;
  out.tk = tk ? [tk.n, now - tk.t, tk.tag].concat(z ? [Number(z.gas), Number(z.price / 10n ** 9n)] : []) : null; // 手里最新的那张取消单：第几号的、存了多少毫秒、暗号；刚签的还有钱包签成了多少：Gas 上限、出价（gwei）。签好的交易本身绝不往外给
  if (m[0]) m[0].low = cheap(m[0]) ? 1 : 0; // 矿工费太低，多半抢不到：页面提醒他重新约
  if (m[0]) { m[0].tk = (T.find((y) => y.n === m[0].n && (m[0].st !== "held" || y.st !== "used")) || {}).fee || ""; m[0].ago = now - m[0].t2; } // tk：这一单有取消单的，用掉它要扣多少（wei），没有是空的；ago：上次变样到现在多少毫秒（手机的钟不一定准）
  return out;
}
/// 取消：要拿得出约的时候那台手机上存的口令
export async function cancel(ctx, db, h, k) { // tk：2 = 取消单替他用掉了，钱包不会卡；1 = 有取消单，还没有节点收下，闹钟会再试；0 = 没有，要他自己在钱包里取消
  const now = Date.now(), r = (await all(db, "SELECT * FROM ba_tx WHERE h=?", h))[0];
  if (!r || r.st !== "held") return { ok: false, st: r ? r.st : "" };
  if (shut(r, now)) return { ok: false, busy: 1 };
  if (toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(k)))).slice(0, 16) !== r.lock) return { ok: false, key: 1 };
  const ok = await run(db, "UPDATE ba_tx SET st='drop', why='me', t2=?, raw=CASE WHEN call=? OR EXISTS (SELECT 1 FROM ba_tk WHERE ba_tk.a=ba_tx.a AND ba_tk.n=ba_tx.n) THEN '' ELSE raw END WHERE h=? AND st='held'" + LOCK, now, B500, h) > 0;
  if (!ok) return shut(r, Date.now()) ? { ok, busy: 1 } : { ok };
  return { ok, tk: isB(r) && await owe(db, r.a, r.n).catch(() => false) ? (await punch(ctx, db, r.a).catch(() => false) ? 2 : 1) : 0 };
}
export { parse };
