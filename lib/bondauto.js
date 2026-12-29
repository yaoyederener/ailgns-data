// 债券「自动领」的后台（站长 2026-12-30：「写」「需要持有创世域名才能使用」「创世域名设置主钱包才能使用」）
// 客户把钱包里 Anubis 的节点换成 https://ailgns.dev/api/rpc，睡前在自己钱包里点一次确认；签好的「替自己领债券」先压在这里，整点额度一刷新、试跑能领到才发出去。
// 资金上的规矩：
//   · 我们手里只有一笔「客户替自己领 LGNS」的交易：收款人是客户自己，改一个字签名就作废，谁拿到都转不走东西。不要私钥、不收押金、不收费，站长不垫一分钱
//   · 只压发给官方固定价池的 claimAll() / claim(第几笔)、金额 0、末尾带本功能记号的；别的交易一律马上转发，绝不压
//   · 整点前绝不发（链上 57 笔提前到的全败）；试跑领不到、这一场装不下的不发，留到下一场，不让客户白付手续费
//   · 客户又发了别的交易：同一个序号的，预约作废；序号更大的，先把压着的放出去，钱包不会卡住
// 用的人：functions/api/rpc.js（钱包连的节点）、functions/api/bond-auto.js（页面和闹钟）。整点的闹钟是 lib/bell.js 借现成的动静敲的，不另装程序
import { keccak256 } from "./evmsig.js";
import { parse, toHex } from "./signedtx.js";
import { NAMES, primaryName, rpc } from "./oracle.js";
import { isStolen } from "./stolen.js";
import { RPCS } from "./teamlib.js";
import { pushInbox } from "./inbox.js";
import { alertOwner } from "./alert.js";
import { fromHK } from "./clientip.js";

export const FIX = "0x3f403751975e1eb06d95901f7ff246513444e71f", LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
export const MARK = "61696c672d6175746f"; // 交易末尾的 "ailg-auto"：官方合约不看它，我们靠它认出「这一笔要压着」
export const HOUR = 3600e3, KEEP = 24 * HOUR, MAX = 20; // 一次预约管 24 小时；先限 20 个钱包同时在排（试运行）
const ROOM = 30000n * 10n ** 9n; // 一场最多放 3 万枚
const FEE_MAX = 5n * 10n ** 18n; // 手续费上限超过 5 DAI 的不收：多半是哪里算错了
const TIP_MIN = 12n * 10n ** 9n; // 出价低于 12 gwei 的不收：节点不要，压着只会白占前面的位子
const XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", LINK = "#/power?tab=bond";
// 官方合约的读法：一场总数 / 这一场已经领走 / 已经领走的是第几个小时的 / 某钱包一共能领 / 某钱包第几笔能领
const V = { cap: "0x440f3da3", used: "0xa07fa7a1", hour: "0xf4f9e5b6", total: "0x267e8ab6", one: "0x6f5244b1" };
// 末尾 = 记号 + 到什么时候为止（秒，4 字节）+ 取消用的锁（页面随机口令的哈希，8 字节）。都在客户签名里，别人改不了
const SHAPE = new RegExp("^(d1058e59|379607f5[0-9a-f]{64})" + MARK + "([0-9a-f]{8})([0-9a-f]{16})$");

const pad = (a) => a.slice(2).padStart(64, "0"), W = (v) => (v && v.length > 2 ? BigInt(v) : 0n), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const low = (x) => String(x || "").toLowerCase(), isAddr = (x) => /^0x[0-9a-f]{40}$/.test(x), isHash = (x) => /^0x[0-9a-f]{64}$/.test(x);
const no = (message) => ({ e: { code: -32000, message } });
export const marked = (x, raw) => (x ? x.to === FIX && x.data.includes(MARK) : low(raw).includes(MARK)); // 发给债券池、带记号的，一律不许直接发出去；拆不开的也看一眼
/// 是不是一笔合格的预约；不是返回 null
export function booking(x) {
  const m = x && x.to === FIX && x.value === 0n && x.chain === 6714 && SHAPE.exec(x.data);
  return m ? { call: m[1], until: parseInt(m[2], 16) * 1000, lock: m[3] } : null;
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
const nonceOf = async (a) => { const x = await race([["eth_getTransactionCount", [a, "latest"]]], (r) => !!val(r[0]), Date.now() + 4000); return x ? parseInt(val(x[0]), 16) : -1; };
// 广播一批签好的交易：五个节点一起发，每一笔只要有一个节点收下就算发出去了。返回 { r: 每一笔的结果（true 或错误）, rest: 还没答完的节点 }
export function cast(raws, ms) {
  const t = pack(raws.map((raw) => ["eth_sendRawTransaction", [raw]])), out = raws.map(() => null);
  let tell; const early = new Promise((ok) => { tell = ok; });
  const rest = Promise.all(RPCS.map((u) => ask(u, t, ms || 8000).then((j) => unpack(j, raws.length), () => null).then((x) => {
    raws.forEach((_, i) => { const y = x && x[i], m = String((y && y.error && y.error.message) || ""); if (val(y) || /already known|known transaction/i.test(m)) out[i] = true; else if (y && y.error && out[i] !== true) out[i] = y.error; });
    if (out.every((y) => y === true)) tell();
  }))).then(() => tell());
  return early.then(() => ({ r: out.map((y) => y || { code: -32000, message: "no node answered" }), rest }));
}

// ---------- 存单（D1）----------
// st：held 压着 / sent 发出去了等结果 / done 领到了 / fail 上链了没领到 / void 客户又发了别的交易，作废 / drop 客户取消或换了新的 / late 24 小时没排上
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
export async function gate(db, origin, a) {
  const c = db ? (await all(db, "SELECT v, t FROM ba_kv WHERE k=?", "g:" + a).catch(() => []))[0] : null;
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

// ---------- 钱包发来一笔签好的交易 ----------
const bj = (ms) => new Date(ms + 8 * HOUR).toISOString().slice(11, 16);
const num = (v, d, k, up) => { const s = 10n ** BigInt(d - k), c = (BigInt(v) + (up ? s - 1n : 0n)) / s, u = 10n ** BigInt(k); return (c / u).toLocaleString("en-US") + "." + String(c % u).padStart(k, "0"); };
const SAY = {
  done: (r) => "🎉 债券自动领成功\n" + (r.why === "gap" ? "" : bj(r.hr || Date.now()) + " 那一场") + "领到 " + num(r.got, 9, 2) + " LGNS，已经在你的钱包里，手续费 " + num(r.paid, 18, 3, 1) + " DAI。还有没领完的，再约一次就行。",
  fail: (r) => "债券这次没领到\n" + (r.why === "gap" ? "你发了别的交易，排在它前面的预约只能先发出去，不在整点，没领到。" : bj(r.hr || Date.now()) + " 那一场被别人先领光了。") + "手续费扣了 " + num(r.paid, 18, 3, 1) + " DAI，债券没少。还想自动领，再约一次就行。",
  void: () => "债券自动领的预约作废了\n约好以后，这个钱包又发了别的交易。预约没发出去，没花钱，债券也没动。还想自动领，重新约一次。",
  late: () => "债券自动领的预约到期了\n24 小时里一直没排上，没发出去，没花钱。还想自动领，再约一次。",
};
// 换状态 + 通知本人。同一次变化只有一个人能改成，不会重复通知
async function turn(env, db, r, st, got, paid) {
  const end = st === "done" || st === "fail" || st === "void";
  if (!await run(db, "UPDATE ba_tx SET st=?, t2=?, got=?, paid=?, raw=CASE WHEN ?=1 THEN '' ELSE raw END WHERE h=? AND st=?", st, Date.now(), String(got || 0), String(paid || 0), end ? 1 : 0, r.h, r.st)) return;
  if (SAY[st] && env.TEAM_KV) await pushInbox(env.TEAM_KV, r.a, "sys", SAY[st]({ ...r, got: got || 0, paid: paid || 0 }), LINK, "ba" + st + r.h.slice(2, 18)).catch(() => {});
}
// 新来的一笔序号排在后面：前面压着的（或者取消过、到期了，但钱包还当它在排队的）先放出去占掉序号，不然新的这笔永远上不了链
async function clear(ctx, db, x) {
  const L = await all(db, "SELECT * FROM ba_tx WHERE a=? AND n<? AND raw<>'' AND st IN ('held','drop','late') ORDER BY n, t", x.a, x.n);
  if (!L.length) return;
  const c = await nonceOf(x.a), go = [...new Map(L.filter((r) => r.n >= c).map((r) => [r.n, r])).values()]; // 同一个序号约过两回的，只放后约的那一笔
  if (!go.length) return;
  const { r, rest } = await cast(go.map((y) => y.raw), 3000); ctx.waitUntil(rest);
  for (let i = 0; i < go.length; i++) if (r[i] === true) await run(db, "UPDATE ba_tx SET st='sent', why='gap', t2=? WHERE h=? AND st=?", Date.now(), go[i].h, go[i].st);
}
// 平常的交易：马上转发。返回 { h } 或 { e }
export async function forward(ctx, db, raw, x) {
  const mine = db && x && x.chain === 6714; // 他在别的链上发过的交易是公开的，谁都能拿来问我们：不是这条链的，不算他「又发了别的交易」
  if (mine) await soon(clear(ctx, db, x), 5000).catch(() => {});
  const { r, rest } = await cast([raw]); ctx.waitUntil(rest);
  if (r[0] !== true) return { e: r[0] };
  if (mine) ctx.waitUntil(all(db, "SELECT * FROM ba_tx WHERE a=? AND n=? AND st='held'", x.a, x.n).then((L) => Promise.all(L.map((y) => turn(ctx.env, db, y, "void")))).catch(() => {}));
  return { h: x ? x.h : "0x" + toHex(keccak256(Uint8Array.from(raw.slice(2).match(/../g), (y) => parseInt(y, 16)))) };
}
// 带记号的：合格就压着；不合格直接拒绝，绝不发出去（拒绝了不花钱，客户在页面上再点一次就行）
export async function hold(ctx, db, raw, x) {
  const k = booking(x), now = Date.now();
  if (!k || x.gas * x.price > FEE_MAX || x.tip < TIP_MIN || x.tip > x.price) return no("this reservation is not valid, nothing was sent");
  if (!db) return no("please try again in a minute, nothing was sent");
  try {
    if ((await all(db, "SELECT h FROM ba_tx WHERE h=?", x.h)).length) return { h: x.h }; // 钱包自己会重发同一笔：不管现在什么状态，都不重新压、也不发
    if (k.until < now) return no("this reservation has expired, nothing was sent");
    if (!(await gate(db, new URL(ctx.request.url).origin, x.a)).no) return no("a Genesis .ailgns name must be the primary name of this wallet, nothing was sent");
    if (Number((await all(db, "SELECT COUNT(*) AS c FROM ba_tx WHERE st='held' AND a<>?", x.a))[0].c) >= MAX) return no("the queue is full, nothing was sent");
    const c = await nonceOf(x.a);
    if (c < 0) return no("please try again in a minute, nothing was sent");
    if (x.n < c) return no("nonce too low");
    await clear(ctx, db, x);
    await db.batch([
      db.prepare("UPDATE ba_tx SET st='drop', why='new', t2=? WHERE a=? AND st='held'").bind(now, x.a), // 重新约：旧的作废
      db.prepare("INSERT INTO ba_tx (h,a,n,raw,call,lock,gas,fee,until,st,t,t2) VALUES (?,?,?,?,?,?,?,?,?,'held',?,?)").bind(x.h, x.a, x.n, raw, k.call, k.lock, "0x" + x.gas.toString(16), String(x.gas * x.price), Math.min(k.until, now + KEEP + HOUR), now, now),
    ]);
    return { h: x.h };
  } catch (e) { return no("please try again in a minute, nothing was sent"); }
}

// ---------- 整点放行 ----------
/// 纯计算：这一场放哪几笔。rows 按先来后到；q[i] = { ok 试跑过没过, amt 能领多少, n 链上序号, bal DAI 余额 }；left = 这一场还剩多少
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
async function release(ctx, db, H, lead) { // lead：自己服务器那一声闹钟，打头阵；别的都是替补，晚一步
  await sleep(H - 1000 - Date.now()); // 整点前一秒才看谁在排：最后十几秒约的也算上；一上点就到期的不算
  const rows = await all(db, "SELECT * FROM ba_tx WHERE st='held' AND until>? ORDER BY why LIKE 'node:%', t LIMIT 40", H + 5000), log = { n: rows.length, sent: 0 }, key = "c:" + H / HOUR; // 上一场节点不收的排到最后，别老占着前面
  if (rows.length) {
    const b = await firstBlock(H);
    if (!lead) await sleep(700);
    if (!b) log.err = "没等到整点后的区块";
    else for (;;) {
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
      const [live, x, own] = await Promise.all([all(db, "SELECT h FROM ba_tx WHERE st='held'").catch(() => null),
        race(Q, good, Date.now() + 3500).then((y) => y || odd && odd.y),
        run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,'',?) ON CONFLICT(k) DO NOTHING", key, Date.now())]), on = new Set((live || []).map((y) => y.h));
      if (!own) { // 别人占着：等他一会儿，他没读到数会让出来，再接着做
        await sleep(800);
        if (Date.now() > H + 7000 || (await all(db, "SELECT k FROM ba_kv WHERE k=?", "r:" + H / HOUR)).length && (await all(db, "SELECT k FROM ba_kv WHERE k=?", key)).length) return { skip: 2 };
        continue;
      }
      if (!x || !live) { log.err = "没读到这一场还剩多少"; await run(db, "DELETE FROM ba_kv WHERE k=?", key); }
      else if (Date.now() > H + 8000) log.err = "太慢了，这一场不发"; // 这时候额度早没了，发出去只会白扣矿工费；再晚客户就能取消了
      else {
        const sec = parseInt(b.timestamp, 16), used = Number(W(val(x[2]))) === Math.floor(sec / 3600) ? W(val(x[1])) : 0n, cap = W(val(x[0])), left = cap > used ? cap - used : 0n;
        const p = choose(rows, rows.map((_, i) => ({ ok: !!val(x[3 + 4 * i]), amt: W(val(x[4 + 4 * i])), n: on.has(rows[i].h) ? parseInt(val(x[5 + 4 * i]), 16) : -1, bal: W(val(x[6 + 4 * i])) })), left);
        log.sec = sec - H / 1000; log.left = Number(left / 10n ** 9n);
        if (p.go.length) {
          const { r, rest } = await cast(p.go.map((y) => y.raw), 4000); ctx.waitUntil(rest);
          log.ms = Date.now() - H; log.sum = Number(p.sum / 10n ** 9n);
          await db.batch(p.go.map((y, i) => r[i] === true ? db.prepare("UPDATE ba_tx SET st='sent', hr=?, why='', t2=? WHERE h=? AND st IN ('held','drop')").bind(H, Date.now(), y.h)
            : db.prepare(MISS).bind("node: " + String((r[i] && r[i].message) || "").slice(0, 80), H, y.h, H)));
          log.sent = r.filter((y) => y === true).length;
        }
        const w = Object.entries(p.why); log.why = w.reduce((o, [, v]) => (o[v] = (o[v] || 0) + 1, o), {});
        if (w.length) await db.batch(w.map(([h, v]) => db.prepare(MISS).bind(v, H, h, H)));
      }
      break;
    }
  }
  await (log.err ? run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO NOTHING", "r:" + H / HOUR, JSON.stringify(log), Date.now()) : put(db, "r:" + H / HOUR, JSON.stringify(log))); // 自己没做成，别把别人做成的那条记录盖掉
  return log;
}
// 看结果：上链了没有、领到多少、序号被别的交易用掉没有、到期没有
async function settle(ctx, db) {
  const now = Date.now(), L = await all(db, "SELECT * FROM ba_tx WHERE st IN ('held','sent') ORDER BY t2 LIMIT 60");
  await run(db, "UPDATE ba_tx SET raw='' WHERE st IN ('drop','late') AND raw<>'' AND t2<?", now - 7 * 24 * HOUR);
  if (!L.length) return { n: 0 };
  const Q = L.flatMap((r) => [["eth_getTransactionCount", [r.a, "latest"]], ["eth_getTransactionReceipt", [r.h]]]), t = pack(Q); // 先问序号、再问回执：反过来的话，正好在中间出块，会把刚上链的当成「被别的交易顶掉了」
  const A = (await Promise.all(RPCS.map((u) => ask(u, t, 6000).then((j) => unpack(j, Q.length), () => null)))).filter(Boolean);
  for (let i = 0; i < L.length; i++) {
    const r = L[i], c = A.map((x) => val(x[2 * i + 1])).find((y) => y && /^0x[01]$/.test(y.status) && Array.isArray(y.logs));
    const gone = A.filter((x) => x[2 * i + 1] && x[2 * i + 1].result === null && val(x[2 * i]) && parseInt(val(x[2 * i]), 16) > r.n).length; // 序号已经用掉、又不是这一笔
    if (c) {
      const got = c.logs.reduce((s, l) => { const tp = l.topics || []; return low(l.address) === LGNS && tp[0] === XFER && tp.length === 3 && low(tp[2]).slice(-40) === r.a.slice(2) ? s + W(l.data) : s; }, 0n);
      await turn(ctx.env, db, r, c.status === "0x1" ? "done" : "fail", got, W(c.gasUsed) * W(c.effectiveGasPrice));
    } else if (gone > 1) await turn(ctx.env, db, r, "void");
    else if (r.st === "held" && now > r.until) await turn(ctx.env, db, r, "late");
    else if (r.st === "sent" && A.filter((x) => val(x[2 * i]) && x[2 * i + 1] && x[2 * i + 1].result === null).length > 1 && now - r.t2 > 60e3) { // 发出去一分钟还没上链、序号也没人用（这条链一秒一个区块）；要两个节点真的说「没有这一笔」，答「忙」的不算
      if (r.why === "gap") await run(db, "UPDATE ba_tx SET st='drop', t2=? WHERE h=? AND st='sent'", now, r.h); // 给别的交易让路的，里面有客户取消过的：不能再排回去
      else if (now > r.until) await turn(ctx.env, db, r, "late");
      else await run(db, "UPDATE ba_tx SET st='held', t2=? WHERE h=? AND st='sent' AND NOT EXISTS (SELECT 1 FROM ba_tx b WHERE b.a=ba_tx.a AND b.st='held')", now, r.h); // 收回来，下一场再发
    }
  }
  return { n: L.length };
}
/// 闹钟响一次。谁都能叫、叫多少次都一样：什么时候放、放哪几笔全由这里按时间和链上数据定
export async function tick(ctx, db) {
  const now = Date.now(), H = Math.round(now / HOUR) * HOUR, near = now >= H - 20e3 && now < H + 3500, ours = fromHK(ctx.request), k = near ? (ours ? "o:" : "p:") + H / HOUR : "settle";
  // 整点那一次：自己服务器来的最多 3 个同时干，外人叫的另外算、最多 2 个，挤不掉自己的；平时 5 秒最多看一次
  const no = near ? Number(((await all(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,'1',?) ON CONFLICT(k) DO UPDATE SET v=CAST(v AS INTEGER)+1 RETURNING v", k, now))[0] || {}).v)
    : await run(db, "INSERT INTO ba_kv (k,v,t) VALUES (?,'',?) ON CONFLICT(k) DO UPDATE SET t=excluded.t WHERE ba_kv.t<?", k, now, now - 5000) ? 1 : 9;
  if (ours) await put(db, "beat", ""); // 「闹钟在响」只认自己服务器叫的
  if (no > (ours || !near ? 3 : 2)) return { skip: 1 };
  if (near) return release(ctx, db, H, ours && no === 1);
  await run(db, "DELETE FROM ba_kv WHERE substr(k,1,2) IN ('g:','o:','p:','c:') AND t<? OR k LIKE 'r:%' AND t<?", now - 2 * 24 * HOUR, now - 30 * 24 * HOUR);
  return settle(ctx, db);
}

// ---------- 页面 ----------
export async function status(ctx, db, a, g) { // g：要不要顺便查主名字是不是创世域名（只有点了按钮才查，平时打开页面不查）
  const now = Date.now(), [beat, held, sum, runs] = await Promise.all([
    all(db, "SELECT t FROM ba_kv WHERE k='beat'"), all(db, "SELECT a FROM ba_tx WHERE st='held' ORDER BY t"),
    all(db, "SELECT st, COUNT(*) AS c, SUM(CAST(got AS REAL)) AS g FROM ba_tx WHERE st IN ('done','fail') GROUP BY st"), all(db, "SELECT k, v FROM ba_kv WHERE k LIKE 'r:%' ORDER BY t DESC LIMIT 6")]);
  const late = now - (beat.length ? beat[0].t : 0), out = { on: late < 65 * 60e3, n: held.length, max: MAX, sum: sum.map((x) => [x.st, x.c, Math.floor((x.g || 0) / 1e9)]), runs: runs.map((x) => [Number(x.k.slice(2)) * HOUR, JSON.parse(x.v)]) };
  if (held.length && beat.length && late > 3 * HOUR && ctx.env.TEAM_KV) ctx.waitUntil(alertOwner(ctx.env, ctx.env.TEAM_KV, "bot:bondauto", 86400, "债券自动领的闹钟停了 " + Math.floor(late / HOUR) + " 小时，还有 " + held.length + " 个钱包在排队，没人替他们发。客户不会亏钱，但领不到。整点是借代注册机器人的动静敲的，先看代注册机器人还在不在跑", LINK).catch(() => {}));
  if (!isAddr(a)) return out;
  const [who, m] = await Promise.all([g ? gate(db, new URL(ctx.request.url).origin, a).catch(() => ({ err: 1 })) : null, all(db, "SELECT h,call,until,st,t,t2,hr,tries,why,got,paid FROM ba_tx WHERE a=? AND NOT (st='drop' AND why='new') ORDER BY t DESC LIMIT 1", a)]);
  out.gate = who; out.pos = held.findIndex((x) => x.a === a) + 1; out.mine = m[0] || null;
  return out;
}
/// 取消：要拿得出约的时候那台手机上存的口令
export async function cancel(db, h, k) {
  const now = Date.now(), H = Math.round(now / HOUR) * HOUR, r = (await all(db, "SELECT * FROM ba_tx WHERE h=?", h))[0];
  if (!r || r.st !== "held") return { ok: false, st: r ? r.st : "" };
  if (now > H - 20e3 && now < H + 15e3) return { ok: false, busy: 1 }; // 正在开场，可能已经发出去了
  if (toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(k)))).slice(0, 16) !== r.lock) return { ok: false, key: 1 };
  return { ok: await run(db, "UPDATE ba_tx SET st='drop', why='me', t2=? WHERE h=? AND st='held'", now, h) > 0 };
}
export { parse };
