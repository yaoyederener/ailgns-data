// LP 拼车 V2 的接口：读链、落库、告诉站长下一步点什么。钱怎么算、账怎么记全在 lib/lp2.js；这里不做算术。
//
// 几条规矩：
//   · 账只跟着链走：扫专户的事件，一段区块记一次（同一段区块不可能记两次），记完拿专户的真实余额核对，差一点都不落库
//   · 每一步 = 数据库里一个整体（batch）：要么全写进去，要么一行都没写；最后一句现算各表合计，和账面对不上就整批退回
//   · 读链的数，至少两个节点说得一模一样才用
//   · 接口不碰私钥、不发交易，只把「该点什么」拼好交给站长自己的钱包
import * as M from "../../lib/lp2.js";
import { RPCS } from "../../lib/teamlib.js";
import { keccak256, recoverAddress } from "../../lib/evmsig.js";
import { readAdminKey, adminKeyOk, safeJsonBody, checkAtomicRateLimits, normRateIp } from "../../lib/sec.js";
import { pushMany } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { isStolen } from "../../lib/stolen.js";
import { clientIp } from "../../lib/clientip.js"; // 走香港那台机器来的，认出客户自己的 IP：不然所有客户合起来算一个人

const { AIL, LGNS, DAI, PAIR, ROUTER, GAUGE, TURB, SEND } = M;
const X = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", TEAM = "0xc9f9a8a2dbf8188ad6610e0239105cabe67c4993", ROOT = "0x" + "1".padStart(40, "0"), DEEP = 400, HOLD = 600, BUSY = 10000; // 发过一万笔以上的钱包，多半是交易所或机器人的，转来的币先挂着等人认（V1 的 1,869 个客户里只有 2 个超过）； 官方社区合约；最顶上那个地址；最多往上数几层（真实的最深 115 层），再深就当上面没有团队长
const AVG = "0x732e959fed889626686f9fbe57233fe32b771963"; // 官方自己记的 AiLGNS 平均价，一小时更新一次：「不到 100 DAI 不收、剩下不到 100 DAI 全退」就是按它算的
const BASE = 0x44697b1f0f42c40fd3b32fe9e653e979c9055efda488351f44d69af52c7ad21an, IMPL = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"; // 官方质押合约里这个池子的存储位置；代理合约「现在用哪个版本」的标准位置
const J = (o, st, age) => new Response(JSON.stringify(o), { status: st || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": age ? "public, max-age=" + age : "no-store" } });
const low = (x) => String(x || "").toLowerCase(), isA = (x) => /^0x[0-9a-f]{40}$/.test(x), hx = (n) => "0x" + n.toString(16), p32 = (x) => (typeof x === "string" ? x.slice(2) : BigInt(x).toString(16)).padStart(64, "0"), big = (h, i) => BigInt("0x" + (String(h).slice(2 + 64 * (i || 0), 66 + 64 * (i || 0)) || "0")), adr = (h) => "0x" + String(h).slice(-40);
const now = () => Math.floor(Date.now() / 1000), say = (m) => { throw Object.assign(new Error(m), { say: true }); };

// ---------- 读链 ----------
// 谁都能往专户转 0 元、转一丁点，也能装成「从专户转出 0 元」，几十块钱就能塞几万笔。节点照单全给，一包几十兆，全读进来内存就撑爆了。所以边收边挑：
// 0 元的转账、授权之类的事件、替专户加的一丁点池子：和对账没关系，扔掉；别人转来、不够最少数的（本来就不算上车），同一个区块、同一种币合成一条，只留合计，余额照样对得上
const TINY = { [AIL]: M.wei(M.MIN.a, M.PER.a), [LGNS]: M.wei(M.MIN.b, M.PER.b), [PAIR]: 10n ** 13n }, COINS = Object.keys(TINY), ADDED = "0x43c967b388d3a4ccad3f7ab80167852e322e5a3fde9893f530252281b2ae8b70";
async function read(r, me, sig) {
  const rd = r.body.getReader(), td = new TextDecoder(), dust = new Map(), quit = () => { rd.cancel().catch(() => {}); }; let out = "", buf = ""; if (sig.aborted) quit(); else sig.addEventListener("abort", quit);
  const pick = (z) => {
    if (!me || !z.includes('"topics"')) return z; const l = JSON.parse(z), tp = l.topics.map(low), a = low(l.address), v = big(l.data);
    if (l.removed || (a === ROUTER && tp[0] === ADDED && big(l.data, 4) < TINY[PAIR])) return "0"; if (!TINY[a]) return z; if (tp[0] !== X || !v) return "0"; // 扔掉的换成一个 0：格式不会坏，最后再把 0 去掉
    if (tp.length !== 3 || tp[2] !== me || tp[1] === me || v >= TINY[a]) return z; const k = l.blockNumber + ":" + COINS.indexOf(a); dust.set(k, (dust.get(k) || 0n) + v); return "0";
  };
  for (;;) {
    const { done, value } = await rd.read(); if (sig.aborted) throw new Error("节点答得太慢"); buf += done ? td.decode() : td.decode(value, { stream: true }); const i = done ? buf.length : buf.lastIndexOf("}") + 1;
    out += buf.slice(0, i).replace(/\{[^{}]*\}/g, pick); buf = buf.slice(i); if (done) break; if (out.length + buf.length > 6e6 || dust.size > 16000) { quit(); throw new Error("节点回的太多"); }
  }
  const j = JSON.parse(out); if (!me || !Array.isArray(j)) return j; j.forEach((y) => { if (y && Array.isArray(y.result)) y.result = y.result.filter(Boolean); }); if (!dust.size) return j;
  const z = j.filter((y) => y && Array.isArray(y.result)).sort((p, q) => q.id - p.id)[0]; // 合成的几条放在最后一问里，顺序固定：几家节点要一模一样才算对上
  if (z) [...dust].sort((p, q) => (p[0] < q[0] ? -1 : 1)).forEach(([k, v]) => { const [b, c] = k.split(":"); z.result.push({ address: COINS[c], topics: [X, "0x" + p32(0), me], data: "0x" + p32(v), blockNumber: b, transactionHash: "dust:" + b, logIndex: "0x" + c }); }); return j;
}
async function ask1(u, Q, stop) {
  const c = new AbortController(), off = () => c.abort(), t = setTimeout(off, 9000); if (stop) stop.addEventListener("abort", off);
  try {
    const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Q.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }))), signal: c.signal }), f = Q.find(([m, p]) => m === "eth_getLogs" && p[0].topics[2]), j = await read(r, f ? f[1][0].topics[2] : "", c.signal);
    return Q.map(([, , soft], id) => { const x = Array.isArray(j) && j.find((y) => y && y.id === id); if (soft && x && x.error && (soft === 3 ? /revert/i : /revert|out of gas|gas required|gas limit/i).test(String(x.error.message))) return ""; if (!x || x.error || x.result === undefined || x.result === null) throw new Error("rpc " + ((x && x.error && x.error.message) || "没答上来")); const v = plain(x.result); return soft === 1 && v === "0x" ? "" : v; });
  } finally { clearTimeout(t); if (stop) stop.removeEventListener("abort", off); }
}
// 各家节点回的格式略有出入，先收拾成一样的再比
const plain = (r) => {
  if (Array.isArray(r)) return r.filter((l) => !l.removed).map((l) => ({ a: low(l.address), tp: l.topics.map(low), d: low(l.data), b: parseInt(l.blockNumber, 16), h: low(l.transactionHash), i: parseInt(l.logIndex, 16) }));
  if (typeof r === "object") return r.timestamp ? { t: parseInt(r.timestamp, 16), h: low(r.hash) } : { to: low(r.to), from: low(r.from) };
  return low(r);
};
// 同一批问题几个节点都问，有两个答得一模一样才算数。问题第三格是 1 = 合约不认这个问法（报错，或者回个空的）也不要紧，当作没有；是 2 = 试跑一笔交易：报错当作没有，回空的是正常（官方换了版本，旧的问法可能没了）；是 3 = 只有合约自己说「没有」才算没有，油费上限之类是节点的毛病，当没答上来
const agree1 = (Q) => new Promise((yes, no) => {
  const seen = new Set(), c = new AbortController(); let left = RPCS.length, why = "";                           // 对上了就把剩下的挂断：同时最多开 6 条线
  RPCS.forEach((u) => ask1(u, Q, c.signal).then((r) => { const k = JSON.stringify(r); if (seen.has(k)) { yes(r); c.abort(); } seen.add(k); }, (e) => { why = String(e.message || e); }).then(() => { if (!--left) no(new Error("节点没对上：" + why.slice(0, 120))); }));
});
// 节点一包最多答一千条（我们自己的那个四百条），多一条就整包都不答。同一个区块里来几百笔，问题就会超：分成几包，一包一包问
export const agree = async (Q) => { const R = []; for (let i = 0; i < Q.length; i += 300) R.push(...(await agree1(Q.slice(i, i + 300)))); return R; };
const call = (to, data, b) => ["eth_call", [{ to, data }, b]], soft = (to, data, b) => ["eth_call", [{ to, data }, b], 1], slot = (to, s, b) => ["eth_getStorageAt", [to, "0x" + p32(s), b]], bal = (coin, a, b) => call(coin, "0x70a08231" + p32(a), b);
// 现在到第几个区块：取第二高的（至少两个节点有），再退 3 块，躲开还没坐稳的
async function tip() { const L = (await Promise.all(RPCS.map((u) => ask1(u, [["eth_blockNumber", []]]).then((r) => parseInt(r[0], 16), () => 0)))).sort((a, b) => b - a); if (!L[1]) throw new Error("节点都没答上来"); return L[1] - 3; }
// 官方每天发完记一次「每 1 LP 到第 d 天累计发了多少」，永远查得到
const accSlot = (d) => { const s = p32(d) + p32(BASE + 4n); return BigInt("0x" + Array.from(keccak256(Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16))), (b) => b.toString(16).padStart(2, "0")).join("")); };

// ---------- 数据库 ----------
// lp2_log 一行 = 一步：s 是这一步之后的整本账头（设置、合计、链上累计、正在走的一班、扫到第几块）。最新一行就是现在。seq 是主键：两个人同时要记下一步，只有一个能成
const TAB = {
  usr: ["u", "bal", "mode", "hold", "dst", "up", "lead", "old", "t", "got", "led", "ga"], dep: ["id", "x", "u", "s", "q", "n", "src", "lock", "t"], pos: ["id", "u", "s", "lp", "nw", "nwd", "lock", "out", "ot", "n", "t"],
  pay: ["id", "u", "dst", "s", "n", "why", "h", "t"], rnd: ["id", "h", "c", "d0", "d1", "who", "a", "b", "lp", "t", "done"],
}, TXT = new Set(["u", "dst", "lead", "x", "s", "src", "why", "h", "c", "who"]), ALIVE = { usr: "1", dep: "q>0", pos: "lp>0", pay: "h=''", rnd: "done=0" };
const made = new WeakSet();
export async function open(env) {
  const db = env.CNH_DB; if (!db) throw new Error("没有数据库");
  if (!made.has(db)) {
    const col = (c, i) => '"' + c + '" ' + (TXT.has(c) ? "TEXT NOT NULL" : "INTEGER NOT NULL CHECK(" + '"' + c + '">=0)') + (i ? (c === "x" ? " UNIQUE" : "") : " PRIMARY KEY");
    await db.batch(Object.keys(TAB).flatMap((k) => [db.prepare("CREATE TABLE IF NOT EXISTS lp2_" + k + " (" + TAB[k].map(col).join(",") + ")")]).concat([
      "CREATE TABLE IF NOT EXISTS lp2_log (seq INTEGER PRIMARY KEY, k TEXT NOT NULL, h TEXT NOT NULL UNIQUE, t INTEGER NOT NULL, j TEXT NOT NULL, s TEXT NOT NULL, ok INTEGER NOT NULL CHECK(ok=1))",
      "CREATE TABLE IF NOT EXISTS lp2_led (seq INTEGER PRIMARY KEY, u TEXT NOT NULL, k TEXT NOT NULL, s TEXT NOT NULL, n INTEGER NOT NULL, x TEXT NOT NULL, t INTEGER NOT NULL)", "CREATE INDEX IF NOT EXISTS lp2_led_u ON lp2_led (u, seq)",
      "CREATE TABLE IF NOT EXISTS lp2_up (a TEXT PRIMARY KEY, r TEXT NOT NULL, t INTEGER NOT NULL DEFAULT 0)", "CREATE TABLE IF NOT EXISTS lp2_lead (a TEXT PRIMARY KEY, st INTEGER NOT NULL, t INTEGER NOT NULL, nm TEXT NOT NULL)", "CREATE TABLE IF NOT EXISTS lp2_lk (k TEXT PRIMARY KEY, t INTEGER NOT NULL)",
      "CREATE INDEX IF NOT EXISTS lp2_dep_on ON lp2_dep (id) WHERE q>0", "CREATE INDEX IF NOT EXISTS lp2_pos_on ON lp2_pos (id) WHERE lp>0", "CREATE INDEX IF NOT EXISTS lp2_pay_on ON lp2_pay (id) WHERE h=''",
    ].map((s) => db.prepare(s))));
    made.add(db);
  }
  return db;
}
const SPAN = 40000;                                                                                             // 对账一次最多问多少个区块（约 11 小时）
const rows = async (db, s, ...a) => (await db.prepare(s).bind(...a).all()).results || [];
const run = async (db, s, ...a) => (await db.prepare(s).bind(...a).run()).meta.changes;
const bigs = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
export async function load(db) { // 一次读完（同一个瞬间的样子）。没开过张返回 null
  const K = Object.keys(TAB), R = (await db.batch([db.prepare("SELECT seq, s FROM lp2_log ORDER BY seq DESC LIMIT 1")].concat(K.map((k) => db.prepare("SELECT * FROM lp2_" + k + " WHERE " + ALIVE[k] + " ORDER BY " + TAB[k][0])), db.prepare("SELECT k, t FROM lp2_lk WHERE k LIKE 'halt%' OR k IN ('far','late')"), db.prepare("SELECT COUNT(*) n FROM lp2_lead WHERE st=1")))).map((r) => r.results || []);
  if (!R[0].length) return null; const S = { ...JSON.parse(R[0][0].s), seq: R[0][0].seq, h: "", t: 0 }; S.w = bigs(S.w, BigInt); K.forEach((k, i) => { S[k] = R[i + 1]; }); const lk = R[K.length + 1], one = (k) => (lk.find((r) => r.k === k) || { t: 0 }).t; S.halt = lk.map((r) => r.k).filter((k) => /^halt/.test(k)); S.far = one("far") || SPAN; S.late = one("late"); S.chiefs = R[K.length + 2][0].n; S.usr = new Map(S.usr.map((r) => [r.u, r])); return M.clean(S);
}
const HEAD = ["cfg", "n", "w", "ids", "job", "odd", "y", "yt", "pool", "day", "acc"];
// 落库。k 这一步是什么，h 这一步的唯一编号（同一段区块、同一个签名只能用一次），j 备注
export async function commit(db, S, k, h, j, more) { // more：要和这一步一起写的别的语句
  const L = more || [], q = (c) => '"' + c + '"', cut = (R) => { const O = []; let z = 0; R.forEach((r) => { const k = JSON.stringify(r).length; if (!O.length || O[O.length - 1].length >= 2000 || z + k > 9e5) { O.push([]); z = 0; } O[O.length - 1].push(r); z += k; }); return O; }, // 数据库一格最多放 2 MB：按长短分，不光按行数（一轮收益一行，里面写着每个人）
    put = (t, C, R, up) => { for (const P of cut(R)) L.push(db.prepare("INSERT INTO lp2_" + t + " (" + C.map(q) + ") SELECT " + C.map((c) => "json_extract(value,'$." + c + "')") + " FROM json_each(?) WHERE 1" + (up ? " ON CONFLICT(" + q(C[0]) + ") DO UPDATE SET " + C.slice(1).map((c) => q(c) + "=excluded." + q(c)) : "")).bind(JSON.stringify(P))); };
  for (const t in TAB) put(t, TAB[t], [...S.W[t]], true); put("led", ["u", "k", "s", "n", "x", "t"], S.W.led);
  const s = JSON.stringify(Object.fromEntries(HEAD.map((c) => [c, c === "w" ? bigs(S.w, String) : S[c]]))), n = S.n, tot = (t, c, w) => "(SELECT COALESCE(SUM(" + c + "),0) FROM lp2_" + t + " WHERE " + w + ")=?";
  const C = [["dep", "q", "q>0 AND s='a'", n.qa], ["dep", "q", "q>0 AND s='b'", n.qb], ["usr", "bal", "1", n.ba], ["pay", "n", "h='' AND s='a'", n.oa], ["pay", "n", "h='' AND s='b'", n.ob], ["pos", "lp", "lp>0 AND s='a'", n.lp], ["pos", "lp", "lp>0 AND s='b'", n.lp]];
  L.push(db.prepare("INSERT INTO lp2_log (seq,k,h,t,j,s,ok) SELECT ?,?,?,?,?,?," + C.map((c) => tot(...c)).join(" AND ")).bind(S.seq + 1, k, h, now(), j || "", s, ...C.map((c) => c[3])));
  try { await db.batch(L); } catch (e) { if (/CHECK/i.test(String(e && e.message)) && (await db.prepare("SELECT MAX(seq) n FROM lp2_log").first()).n > S.seq) throw new Error("UNIQUE 被人抢先"); throw e; } // 两边同一瞬间记账：后到的那个先撞上的是「合计对不上」，不是编号。编号已经往前走了，就是被人抢先，不是账错，重来
  S.seq++; const led = S.W.led; M.clean(S); return led;
}
const lost = (e) => /UNIQUE/i.test(String(e && e.message)); // 别人抢先记了一步：重新读账再来
// 改账的唯一入口：读账 → 改 → 落库；被人抢先就重来
async function step(db, k, h, fn, more) {
  for (let i = 0; ; i++) {
    const S = await load(db); if (!S) say("还没开张"); if (h && (await rows(db, "SELECT 1 FROM lp2_log WHERE h=?", h)).length) say("这一次已经处理过了"); const j = fn(S);
    try { await commit(db, S, k, h || k + ":" + (S.seq + 1), typeof j === "string" ? j : "", more && more()); return S; } catch (e) { if (!lost(e) || i > 5) throw e; }
  }
}

// 停机牌：对账对不上（halt:sync）、后台判定要先停（halt:next）的时候挂上，客户那一页就不再收币；好了自己摘
async function flag(db, S, k, on) {
  if (on === S.halt.includes(k)) return; if (on) await run(db, "INSERT INTO lp2_lk (k,t) VALUES (?,?) ON CONFLICT(k) DO NOTHING", k, now()); else await run(db, "DELETE FROM lp2_lk WHERE k=?", k);
  S.halt = S.halt.filter((x) => x !== k).concat(on ? [k] : []); memo = null;
}
const flaky = (e) => /D1_/.test(String(e && e.message)) && !/SQLITE_(CONSTRAINT|TOOBIG)/.test(String(e.message)); // 数据库一时连不上，不是账的问题

// V1 的名单：只读
async function veterans(env) { const E = await env.TEAM_KV.get("lpmatch:entries", "json"), o = {}; (Array.isArray(E) ? E : []).forEach((e) => { o[low(e.user)] = 1; }); return o; }

// ---------- 对账：把新的区块记进来 ----------
export async function sync(env, ctx) {
  const db = await open(env), S = await load(db); if (!S) return null;
  try { const Z = await scan(env, ctx, db, S); if (S.late) { await run(db, "DELETE FROM lp2_lk WHERE k='late'"); memo = null; Z.late = 0; } return Z; }
  catch (e) { if (!e.halt && !flaky(e) && !S.late) { await run(db, "INSERT INTO lp2_lk (k,t) VALUES ('late',?) ON CONFLICT(k) DO NOTHING", now()).catch(() => {}); memo = null; } throw e; } // 从这一刻起一直对不上节点：过了 10 分钟，客户那一页就停收
}
async function scan(env, ctx, db, S) {
  const V = S.cfg.v, y0 = S.y, top = await tip(), far0 = S.far, t9 = Date.now(); if (top <= y0) return S;
  let to, got, far = far0, t1; const keep = async () => { if (far !== S.far) { await run(db, "INSERT INTO lp2_lk (k,t) VALUES ('far',?) ON CONFLICT(k) DO UPDATE SET t=excluded.t", far); S.far = far; } };
  while (!got) {
    to = Math.min(top, y0 + far); t1 = Date.now(); const R = []; for (let b = y0 + 1; b <= to; b += 5000) R.push({ fromBlock: hx(b), toBlock: hx(Math.min(b + 4999, to)) });
    // 连着这一段最后一个区块一起问：落后的节点没有这个区块，它的回答（少了事件）就作废
    got = await agree([["eth_getBlockByNumber", [hx(to), false]]].concat(R.flatMap((r) => [["eth_getLogs", [{ ...r, address: [AIL, LGNS, PAIR, GAUGE, TURB, ROUTER, SEND], topics: [null, "0x" + p32(V)] }]], ["eth_getLogs", [{ ...r, address: [AIL, LGNS, PAIR], topics: [X, null, "0x" + p32(V)] }]]]))).then((r) => r.slice(1).flat(), async (e) => {
      // 有人故意往专户塞几万笔转账，节点嫌太多、答得太慢、断线：不管哪一种，都把这一段缩短了再问，最短一次一个区块。缩到多短记进库：这一次没成，下次从这么短问起
      const one = to - y0 === 1; far = Math.max(1, Math.ceil((to - y0) / 8)); await keep(); if (one || Date.now() - t9 > 10000) throw e; return null; });
  }
  if (far < SPAN) far = Math.min(SPAN, far * (Date.now() - t1 < 3000 ? 8 : 2));                                     // 答上来了：下一次多问一点，答得慢就少加一点。一定要加，不然节点慢下来以后，账永远追不上
  await keep();
  const by = new Map(); got.sort((p, q) => p.b - q.b || p.i - q.i).forEach((l) => { const x = by.get(l.h) || { h: l.h, b: l.b, to: "", ts: 0, logs: [] }; if (!x.logs.some((z) => z.i === l.i)) x.logs.push(l); by.set(l.h, x); });
  let T = [...by.values()].map((x) => ({ x, f: M.facts(x, V) })); const come = (o) => o.f.in.filter((d) => M.down(d.v, M.PER[d.s]) >= M.MIN[d.s]), real = (o) => o.f.mine || o.f.claim > 0n || come(o).length > 0;
  const Z = T.filter(real), cut = Z[120]; if (cut) { to = Math.max(cut.x.b - 1, Z[0].x.b); T = T.filter((o) => o.x.b <= to); }               // 一次最多记 120 笔，多的下一次接着记
  const K = T.filter(real), B = [...new Set(K.map((o) => o.x.b))], U = [...new Set(K.flatMap((o) => (o.f.mine ? [] : come(o).map((d) => d.u))))], at = hx(to);
  const r = await agree([bal(AIL, V, at), bal(LGNS, V, at), bal(PAIR, V, at), slot(GAUGE, BASE + 2n, at), call(PAIR, "0x0902f1ac", at), call(PAIR, "0x18160ddd", at), ["eth_getBlockByNumber", [at, false]], soft(TURB, "0xed1bd76c" + p32(10n ** 18n), at)].concat(B.map((b) => ["eth_getBlockByNumber", [hx(b), false]]), K.map((o) => ["eth_getTransactionByHash", [o.x.h]]), U.map((u) => ["eth_getCode", [u, at]]), U.map((u) => ["eth_getTransactionCount", [u, at]])));
  const time = new Map(B.map((b, i) => [b, r[8 + i].t])); K.forEach((o, i) => { o.x.to = r[8 + B.length + i].to; }); T.forEach((o) => { o.x.ts = time.get(o.x.b) || r[6].t; });
  const eoa = Object.fromEntries(U.map((u, i) => { const c = r[8 + B.length + K.length + i]; return [u, (c === "0x" || c.startsWith("0xef0100")) && parseInt(r[8 + B.length + K.length + U.length + i], 16) < BUSY]; })), d9 = Number(big(r[3])), day = d9 >= S.day && d9 <= M.dayOf(r[6].t) ? d9 : S.day, old = {}; // 官方换了版本、这一格挪了地方：读出来的不像样，就用上次的
  if (U.length) Object.assign(old, await veterans(env));
  const lo = Math.max(71, Math.min(S.n.dd || day, day - 15)), acc = { ...S.acc }, miss = []; for (let d = lo; d <= day; d++) if (!acc[d]) miss.push(d);
  if (miss.length) (await agree(miss.map((d) => slot(GAUGE, accSlot(d), at)))).forEach((v, i) => { acc[miss[i]] = String(big(v)); });
  for (let i = 0; ; i++) {
    if (i) { S = await load(db); if (S.y !== y0) return S; }
    try {
    const x = { eoa, old, day, acc: (d) => { if (!acc[d]) throw new Error("没有第 " + d + " 天的收益记录"); return BigInt(acc[d]); } }; T.forEach((o) => M.book(S, o.x, x));
    const p0 = S.pool, t0 = S.yt; Object.assign(S, { y: to, yt: r[6].t, day, pool: { ra: M.down(big(r[4], 0), M.WA), rb: M.down(big(r[4], 1), M.WB), ls: M.down(big(r[5]), M.WL), px: r[7] ? Number(big(r[7]) / 10n ** 12n) / 1e6 : p0.px }, acc: Object.fromEntries(Object.entries(acc).filter(([d]) => d >= lo)) });
    const o = M.stale(S, S.yt); if (o) M.cancel(S, S.yt);
    if (S.w.ca !== big(r[0]) || S.w.cb !== big(r[1]) || S.w.cl !== big(r[2])) { const m = "拼车 V2 对账停了：账上和专户真实余额不一样（区块 " + to + "）。钱没动，先别点后台，让技术人员看。"; if (ctx) ctx.waitUntil(alertOwner(env, env.TEAM_KV, "lp2:sync", 21600, m, "#/lp2/admin").catch(() => {})); throw new Error(m); }
    await flag(db, S, "halt:sync", false);
    const moved = to - y0 >= 600 && Math.abs(S.pool.ra * p0.ls / (S.pool.ls * p0.ra) - 1) > 0.003;                // 池子的价动了：写一次，不然客户看到的「现在值」是一个多小时以前的
    if (!T.length && !o && !moved && to === top && to - y0 < 5000 && S.yt - t0 < 3000) return S;                  // 什么都没发生：不写库，下次从原来的地方接着扫。最久 50 分钟写一次：两小时没写，客户那一页会当成停了
    const led = await commit(db, S, "sync", "b" + (y0 + 1), K.map((z) => z.x.h).join(" ").slice(0, 9000)); if (ctx) ctx.waitUntil(tell(env, S, led)); S.more = to < top; return S;
    } catch (e) { if (lost(e) && i < 6) continue; if (!lost(e) && !flaky(e)) { await flag(db, S, "halt:sync", true).catch(() => {}); e.halt = 1; } throw e; } // 账记不下去：挂停机牌，别让客户接着转币进来
  }
}
// 站内信：收到币、上车、下车、搭档走了
const amt = (s, n) => (s === "a" ? (n / M.UA).toLocaleString("en-US", { maximumFractionDigits: 4 }) + " AiLGNS" : (n / M.UB).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " LGNS");
async function tell(env, S, led) {
  const say1 = { in: (l) => "🚗 拼车 V2：收到你的 " + amt(l.s, l.n) + "\n已经在排队，下一班发车就上车。发车前随时能全额退。", go: (l) => "🚗 拼车 V2：你上车了\n" + amt(l.s, l.n) + " 已经进池子，最快明天开始有收益。", off: (l) => "🚗 拼车 V2：你下车了\n" + amt(l.s, l.n) + " 已经开单，下次发钱时到你钱包。", bk: (l) => "🚗 拼车 V2：你的搭档提前走了\n你的 " + amt(l.s, l.n) + " 退回排队，下一班最先上车。官方扣的那一份由他补给你。" };
  await pushMany(env.TEAM_KV, led.filter((l) => say1[l.k]).slice(0, 300).map((l) => [l.u, say1[l.k](l)]), "sys", "#/lp2").catch(() => {});
  if (S.odd.length) await alertOwner(env, env.TEAM_KV, "lp2:odd", 21600, "拼车 V2 停下了：" + S.odd[0].m + "。钱没动，让技术人员看。", "#/lp2/admin").catch(() => {});
}

// ---------- 官方上下级 ----------
// 往上数到顶。绑过的一辈子不会变，查过就记住；没绑的（r 是空的）记半小时，过后重查；每天领收益之前那一遍（all），只认 5 分钟内查过的。一次最多查 ms 毫秒，没查完下次接着往后查
async function chains(db, L, ms, all) {
  const up = new Map(), end = new Set(), fresh = [], t = Date.now() + ms; (await rows(db, "SELECT a, r, t FROM lp2_up")).forEach((x) => { if (x.r) up.set(x.a, x.r); else if (now() - x.t < (all ? 300 : 1800)) end.add(x.a); });
  const top = (u) => { let a = u, n = 0; while (up.has(a) && n < DEEP) { a = up.get(a); n++; } return n < DEEP ? a : ROOT; }, tips = () => [...new Set(L.map(top))].filter((a) => !end.has(a) && a !== ROOT);
  let need = tips(); for (let i = 0; i < 60 && need.length && Date.now() < t; i++) { const P = need.slice(0, 200), r = await agree(P.map((a) => call(TEAM, "0x08ae4b0c" + p32(a), "latest"))).catch(() => null); if (!r) break; P.forEach((a, i) => { const b = adr(r[i].slice(0, 130)), no = /^0x0{40}$/.test(b) || b === a; if (no) end.add(a); else up.set(a, b); fresh.push({ a, r: no ? "" : b }); }); need = tips(); }
  if (fresh.length) await db.prepare("INSERT INTO lp2_up (a, r, t) SELECT json_extract(value,'$.a'), json_extract(value,'$.r'), ? FROM json_each(?) WHERE 1 ON CONFLICT(a) DO UPDATE SET r=excluded.r, t=excluded.t WHERE lp2_up.r=''").bind(now(), JSON.stringify(fresh)).run();
  // 节点问不动就停在这里：已经知道的照用，剩下的（left）下次接着问
  const above = (u) => { const R = []; let a = up.get(u); while (a && R.length < DEEP) { R.push(a); a = up.get(a); } return R; }, left = new Set(need);
  return { above, done: (u) => !left.has(top(u)) };
}
// 每个客户归哪位团队长：往上数最近的、有席位的那位。平时只查新来的（up = 0）和「归的那位已经没有席位了」的
async function leads(db, S, ms, all) { // all：所有人都重新数一遍：可能有新的团队长，也可能他后来才绑定上级
  const W = (await rows(db, "SELECT a FROM lp2_lead WHERE st=1")).map((r) => r.a), ok = new Set(W), L = [...S.usr.values()].filter((r) => all || !r.up || (r.lead && !ok.has(r.lead))).map((r) => r.u); if (!L.length) return S;
  const c = ok.size ? await chains(db, L, ms || 12000, all) : null, who = new Map(L.map((u) => [u, c ? c.above(u).find((x) => ok.has(x)) || (c.done(u) ? "" : null) : ""])), slow = [...who.values()].includes(null); // 一位团队长都没有，就不用去问社区合约。null：还没数到顶，也没碰到团队长（slow：接着再查）。上下级绑了就不能改，碰到的第一位就是最近的，再往上不用等
  const diff = (Z) => { const m = {}; who.forEach((a, u) => { const r = Z.usr.get(u); if (r && (a !== null ? !r.up || a !== r.lead : r.lead && !ok.has(r.lead))) m[u] = a; }); return m; }; if (!Object.keys(diff(S)).length) return Object.assign(S, { slow });
  // 查的这几秒里，席位变了（那一句会撞上 NOT NULL，整步作废），或者链上又记了新账：这次的结果不算，下次重查。客户点点设置不碍事，不然一个人就能把发车拖住
  try { return Object.assign(await step(db, "leads", "", (Z) => { if (Z.y > S.y) throw S; M.rule(Z, "leads", { m: diff(Z) }, now()); }, () => [db.prepare("INSERT INTO lp2_lk (k,t) SELECT 'leads',NULL WHERE EXISTS (SELECT 1 FROM lp2_lead WHERE (st=1)<>(a IN (SELECT value FROM json_each(?))))").bind(JSON.stringify(W))]), { slow }); }
  catch (e) { if (e !== S && !/NOT NULL/i.test(String(e && e.message))) throw e; return Object.assign(await load(db), { slow: true }); }
}

// ---------- 团队长的席位 ----------
// 站长 2027-01-01 定：必须官方社区等级达到 P1 或以上（level >= 1）且钱包持有 1 枚创世域名，才可自助申请、当场生效；一共 M.CHIEFS 个席位，先到先得。lp2_lead 的 st：0 没有席位、可以申请，1 有席位，2 平台取消的，3 域名不在了、席位空出来的；nm 记「创世编号:域名编号」
// 席位跟着域名走：卖掉、转走、挂出去卖，席位就空出来。不然拿一枚域名在几个钱包之间倒一圈，就能占好几个席位
const NAMES = "0xbc408e9d7350967e7247c917a086cb4ece0ed988", tid = (nm) => (String(nm).match(/^\d+:([0-9a-f]{64})$/) || [])[1];
async function levelOf(a) { // 查询官方社区等级（P1 及以上为 level >= 1）；读不到或返回异常一律抛错，不放行
  const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
  try {
    const r = await fetch("https://awakehelix.io/api/v1/level/" + a, { headers: { "user-agent": "Mozilla/5.0", accept: "application/json" }, signal: c.signal });
    if (!r.ok) throw new Error("level http " + r.status);
    const j = await r.json();
    if (!j || low(j.address) !== a || (j.level !== null && !Number.isInteger(j.level))) throw new Error("level bad");
    return j.level || 0;
  } finally { clearTimeout(t); }
}
const held = async (L) => (await agree(L.map((x) => ["eth_call", [{ to: NAMES, data: "0x6352211e" + x.id }, "latest"], 3]))).map((r, i) => !!r && adr(r) === L[i].a && !isStolen(L[i].id)); // 去链上核对主人：这枚域名现在真的在这个钱包里
async function genesis(ctx, a, had) { // 这个钱包手里的创世域名。先用现成的名单找（被盗的、销毁的、挂在市场里的都不在里面），再去链上核对
  const c = new AbortController(), t = setTimeout(() => c.abort(), 9000); let j = {};
  try { const r = await fetch(new URL(ctx.request.url).origin + "/api/name-owned?a=" + a, { signal: c.signal }); if (r.ok) j = await r.json(); } finally { clearTimeout(t); }
  if (!Array.isArray(j.list) || !j.gk) throw new Error("域名名单没读到"); // gk：创世编号表读到了。没读到的时候每个域名都没有编号，不能当成「没有创世域名」
  if (had && j.list.some((x) => x.id === had && x.no > 0 && !(x.exp > 0 && x.exp < now()))) throw new Error("名单还没更新"); // had：以前记着的那一枚，链上已经不在他手里。他转走了，名单还说在他手里：慢一两分钟，这时候刚买进的新一枚也还看不到，等它跟上
  const L = j.list.filter((x) => x.no > 0 && /^[0-9a-f]{64}$/.test(x.id)).slice(0, 50).map((x) => ({ a, id: x.id, nm: x.no + ":" + x.id })), ok = await held(L); return L.filter((x, i) => ok[i]).map((x) => x.nm);
}
async function sweep(ctx, db) { // 有席位的挨个看一遍：记着的那一枚不在了，看他还有没有别的；一枚都没有，席位空出来。读不到的席位先留着，不冤枉人，但也不算看完
  const A = (await rows(db, "SELECT a, nm FROM lp2_lead WHERE st=1")).map((r) => ({ ...r, id: tid(r.nm) })), L = A.filter((r) => r.id), ok = L.length ? await held(L).catch(() => null) : [], t = Date.now(); let all = true; if (!ok) return false;
  const B = L.filter((r, i) => !ok[i]).concat(A.filter((r) => !r.id)).sort(() => Math.random() - 0.5); // 没记域名的，是老规矩那时候站长点「通过」的：也得有一枚。打乱：有一个老是读不出来，也不挡着后面的
  while (B.length) { if (Date.now() - t > 8000) return false; await Promise.all(B.splice(0, 4).map(async (x) => { const G = await genesis(ctx, x.a, x.id).catch(() => { all = false; return null; }); if (G) await run(db, "UPDATE lp2_lead SET st=?, nm=? WHERE a=? AND st=1 AND nm=?", G.length ? 1 : 3, G[0] || x.nm, x.a, x.nm); })); }
  return all; // false：没看完（人多、节点或名单一时没读到、名单还没更新），过一会儿接着再看
}

// ---------- 站长 ----------
const ver = (L) => L.map((x) => x.slice(-40)).join("");                                                        // 官方三个合约现在用的是哪个版本
// 和账同一个区块上的链上现状
async function scene(db, S) {
  const V = S.cfg.v, at = hx(S.y), al = (c, s) => call(c, "0xdd62ed3e" + p32(V) + p32(s), at), two = (a, b) => p32(a) + p32(b);
  const r = await agree([["eth_getTransactionCount", [V, at]], soft(GAUGE, "0xb3204c26" + two(PAIR, V), at), soft(GAUGE, "0x963fdeb3" + two(PAIR, V), at), soft(TURB, "0x9886c2a5" + p32(V), at), soft(TURB, "0xc3f9ab58" + p32(V), at), bal(DAI, V, at), al(AIL, SEND), al(LGNS, SEND), al(DAI, TURB), al(PAIR, GAUGE), al(AIL, ROUTER), al(LGNS, ROUTER), al(PAIR, ROUTER), slot(GAUGE, BigInt(IMPL), at), slot(TURB, BigInt(IMPL), at), slot(ROUTER, BigInt(IMPL), at)]);
  const n = big(r[4], 1), odd = n > 20000n || r[4].length !== 130 + 64 * Number(n), wait = big(r[3]), ids = odd ? [] : Array.from({ length: Number(n) }, (_, i) => big(r[4], 2 + i)).slice(-60), Q = ids.map((i) => soft(TURB, "0x632a4861" + p32(i), at)).concat([10n ** 18n].concat(wait > 0n ? [wait] : []).map((v) => soft(TURB, "0xed1bd76c" + p32(v), at)), [soft(AVG, "0xed450b30", at)]), z = await agree(Q), avg = z.pop(), px = z[ids.length], usd = (h) => Number(big(h) / 10n ** 12n) / 1e6; if (px) S.pool = { ...S.pool, px: Math.min(usd(px), usd(avg) || usd(px)) }; // 币价每次都现问，当下的价和官方的平均价取低的：价算高了，会以为剩下的够官方的最低数，一点退出就把留下的人也退掉
  const dumb = odd || r.slice(1, 4).concat(z).includes("") || !big(z[ids.length]);                                                      // 官方合约不认旧的问法了：读不出来的当没有
  const L = (await Promise.all(RPCS.map((u) => ask1(u, [["eth_getTransactionCount", [V, "pending"]]]).then((x) => parseInt(x[0], 16), () => -1)))).filter((x) => x >= 0), n0 = parseInt(r[0], 16); if (!L.length) throw new Error("节点没答上来"); let n1 = Math.max(...L);
  if (n1 > n0) { // 只有少数节点说「还有一笔在路上」，而且说了十分钟：多半是它记着一笔早就作废的，不等它了。退出质押另外有「点过一次」拦着
    const k = "wait:" + n0; await run(db, "INSERT INTO lp2_lk (k,t) VALUES (?,?) ON CONFLICT(k) DO NOTHING", k, now()); if (L.filter((x) => x > n0).length * 2 < L.length && now() - (await db.prepare("SELECT t FROM lp2_lk WHERE k=?").bind(k).first()).t > HOLD) n1 = n0;
  }
  return { t: S.yt, n0, n1, dumb, day: S.day, pend: big(r[1]), lp: big(r[2]), wait, dai: big(r[5]), pool: S.pool, acc: (d) => (S.acc[d] ? BigInt(S.acc[d]) : say("缺第 " + d + " 天的收益记录")), q: wait > 0n ? big(z[ids.length + 1], 2) : 0n, locks: ids.map((id, i) => ({ id: String(id), amt: big(z[i], 1), at: Number(big(z[i], 2)), done: big(z[i], 3) !== 0n })), al: { as: big(r[6]), bs: big(r[7]), dt: big(r[8]), lg: big(r[9]), ar: big(r[10]), br: big(r[11]), lr: big(r[12]) }, impl: ver(r.slice(13)) };
}
const room = (S) => Math.max(0, S.cfg.cap - M.md(S.n.lp, S.pool.ra, S.pool.ls)); // 离总额上限还能加多少 AiLGNS
// 发钱前先在链上试跑；有人收不了币（被官方拉黑之类），只把他挑出来，不拖累别人；一种币全卡住了，也不拖累另一种
async function tryPay(S, st, idle) {
  const test = async (s, G) => { // G：一组一组的单，每组当一笔试跑。几个节点同时问，说行的不比说不行的少才算行：落后的节点会乱说
    const Q = G.map((L) => ["eth_call", [{ from: S.cfg.v, to: SEND, data: M.batch(s, L).data }, "latest"], 2]), R = (await Promise.all(RPCS.map((u) => ask1(u, Q).catch(() => null)))).filter(Boolean); if (R.length < 2) throw new Error("节点没答上来");
    return G.map((_, i) => R.filter((r) => r[i] !== "").length * 2 >= R.length);
  };
  const bad = new Set(), no = []; let many = 0;
  for (const s of ["a", "b"]) for (let miss = 0; ;) {
    if (miss > 20) { many = 1; break; } const q = M.payable(S, bad, s); if (!q.n) break; let L = q.L;
    if (!(await test(s, [L]))[0]) { const r = await test(s, L.map((p) => [p])); L.forEach((p, i) => { if (!r[i]) { bad.add(p.id); no.push(p); miss++; } }); L = L.filter((p, i) => r[i]); while (L.length > 1 && !(await test(s, [L]))[0]) L = L.slice(0, L.length >> 1); } // 单独发都行、合起来不行：对半分着发
    if (L.length) return { ...st, ...M.batch(s, L), more: M.payable(S, bad).n - L.length, no: no.slice(0, 20) };
  }
  return many ? { k: "stop", why: ["一大批钱在链上试跑都没通过，先别发"].concat(no.slice(0, 5).map((p) => p.dst + " 收不了")) } : { ...idle, no: no.slice(0, 20) }; // 剩下的都是收不了币的：别的都办完了
}
// 刚读出来的账 Z 接上刚才对到的区块 Y（中间没有专户的动静，所以没落库）。别人已经对到更后面了，就不能往回拨，让他重来
const seen = (Z, Y) => { if (Z.y > Y.y) say("账刚更新过，请再点一次"); return Object.assign(Z, { y: Y.y, yt: Y.yt, day: Y.day, pool: Y.pool, acc: Y.acc }); };
// 现在该点什么。arm = 站长真的点了：这时才给拼好的交易。退出质押点两次会真的退两次，所以 3 分钟内只给一次
async function next(env, ctx, arm) {
  const db = await open(env); let Y, S; try { Y = await sync(env, ctx); for (let i = 0; i < 3 && Y && Y.more; i++) Y = await sync(env, ctx); } catch (e) { if (!e.halt && flaky(e)) throw e; if (!e.halt) { S = await load(db); return { S, C: null, st: { k: "sync", left: Math.max(0, now() - S.yt), slow: 1, why: S.late && now() - S.late > 600 ? String(e.message).slice(0, 160) : "" } }; } return { S: await load(db), C: null, st: { k: "stop", why: [/[\u4e00-\u9fff]/.test(e.message) ? e.message : "对账的时候出了意外，隔几分钟再对一次。还是这样，把这句话发给技术人员：" + e.message] } }; } // 对不上账也要把后台打开：站长要能点「先停收」
  S = Y; if (!S) return { S, C: null, st: { k: "new" } }; if (S.more || now() - S.yt > 300) return { S, C: null, st: { k: "sync", left: Math.max(0, now() - S.yt) } };
  const fresh = [...S.usr.values()].some((r) => !r.up), late = S.day > S.n.dd && S.pos.length > 0;                 // late：每天领收益之前，先看团队长的域名还在不在，再把每个人归谁重新数一遍
  const all = !late || (await sweep(ctx, db).catch(() => false));
  const Z = fresh || late ? await leads(db, S, 0, late).catch((e) => { if (flaky(e)) throw e; return null; }) : S; if (Z && Z !== S) S = seen(Z, Y); let who = 0;
  // 还有人没核对完归哪位团队长：先别领收益、别发车，不然奖励会记错人。10 分钟都没核对完（官方的社区合约坏了、域名名单一直读不到）：收益照领、钱照发，只是先不发车。隔了一小时再来，重新数 10 分钟
  if (!Z || !all || S.slow || S.pos.some((p) => !(S.usr.get(p.u) || { up: 1 }).up)) { await run(db, "INSERT INTO lp2_lk (k,t) VALUES ('who',?) ON CONFLICT(k) DO UPDATE SET t=excluded.t WHERE excluded.t-lp2_lk.t>3600", now()); who = now() - (await db.prepare("SELECT t FROM lp2_lk WHERE k='who'").first()).t > HOLD ? 2 : 1; } else await run(db, "DELETE FROM lp2_lk WHERE k='who'");
  const C = Object.assign(await scene(db, S), { who }); Y.pool = S.pool; let st = M.todo(S, C);
  if (st.k === "redo") { // 没点过「退出质押」的才能作废：点过的，那一笔可能还在路上
    const z = await db.prepare("SELECT t FROM lp2_lk WHERE k=?").bind("exit:" + S.job.t).first(); if (z) st = { k: "exit" }; else {
      const T = S.job.t; try { S = await step(db, "redo", "", (Z) => { M.undo(seen(Z, Y), S.pool); }, () => [db.prepare("INSERT INTO lp2_lk (k,t) VALUES (?,?)").bind("exit:" + T, now())]); st = M.todo(S, C); } // 作废和记号写在同一步：另一台设备刚好在点「退出质押」，两件事只能成一件
      catch (e) { if (!lost(e)) throw e; st = { k: "exit" }; }
    }
  }
  if ((st.k === "pay" || (st.k === "idle" && S.w.ex > 5n * 10n ** 16n)) && S.w.ex >= 10n ** 15n && !S.job && !S.pay.some((p) => p.why === "own") && M.own(S).a > 10n ** 16n) { S = await step(db, "own", "", (Z) => { M.sweep(seen(Z, Y), now()); }); st = M.todo(S, C); } // 平台那份跟着客户的一起发出去
  if (st.k === "pay") st = await tryPay(S, st, M.todo({ ...S, pay: [] }, C));
  await flag(db, S, "halt:next", st.k === "stop");
  if (st.k === "exit") { // 退出质押，链上没有东西挡第二次：同一时间只许有一个钱包弹窗。钱包点了拒绝，或者站长说弹窗没了，才放下一个；没了结以前，打开后台看到的也是「点过一次」
    const k = "exit:" + S.job.t; if (arm && (await run(db, "INSERT INTO lp2_lk (k,t) VALUES (?,?) ON CONFLICT(k) DO NOTHING", k, now())) === 1) st = { ...st, nonce: hx(C.n0) };
    else { const z = await db.prepare("SELECT t FROM lp2_lk WHERE k=?").bind(k).first(); if (z || arm) st = { k: "twice", hold: HOLD, at: z ? z.t : now() }; }
  }
  if (!arm && st.data) st = { ...st, data: "" };
  return { S, C, st };
}
const num = (k, v) => (typeof v === "bigint" ? String(v) : v), folks = (S) => new Set(S.pos.filter((p) => p.s !== "p").concat(S.dep.filter((d) => d.src !== "?")).map((x) => x.u)).size; // 有座位的、排着队的，一共几个人
function desk(S, C, st) { // 后台页要看的数
  if (!S) return { st, now: now() }; const o = M.own(S), U = [...S.usr.values()], d = S.day, use = S.acc[d] && S.acc[d - 1] ? Math.ceil(S.n.lp / M.UL * Number(BigInt(S.acc[d]) - BigInt(S.acc[d - 1])) / 1e18 * S.pool.px * 1.025) : 0; // use：一天大约要垫多少 DAI
  return { st, sum: { ...S.n, use, people: folks(S), own: { a: String(o.a), b: String(o.b), ex: String(S.w.ex) }, dai: C && String(C.dai), wait: C && String(C.wait), pend: C && String(C.pend) }, cfg: S.cfg, y: S.y, yt: S.yt, pool: S.pool, job: S.job, sched: M.sched(S, S.yt), ask: S.dep.filter((d) => d.src === "?"), hold: U.filter((r) => r.hold || r.dst).slice(0, 50), out: S.pos.filter((p) => p.out).length, wild: C && C.impl !== S.cfg.impl ? C.impl : "", dumb: C && C.dumb ? 1 : 0, now: now() };
}

// ---------- 签名 ----------
// 客户和站长改账都要钱包签一段看得懂的字。字是这边按收到的参数重新拼的，差一个字就认不出来；10 分钟内有效，一个编号只能用一次
const bj = (t) => new Date((t + 28800) * 1000).toISOString().slice(0, 19).replace("T", " ");
const WORD = { mode: (q) => (q.v ? "收益自动复投" : "收益每天发到我钱包"), back: () => "把排队的币退给我", out: (q) => ["不下车了，继续坐", "我要下车：等人接我的座位，一分不扣", "我要马上下车：不等人接，按官方规则扣，大约拿回九成"][q.v], team: () => "申请开社区拼车", mine: () => "看我的团队长奖励" };
export const text = (q) => "AiLGNS 拼车 V2\n操作：" + (WORD[q.act] || (() => "站长 " + q.act + " " + JSON.stringify(q.d)))(q) + (q.id ? "\n编号：第 " + q.id + " 号" : "") + "\n钱包：" + q.a + "\n时间：" + bj(q.t) + "（北京）\n验证码：" + q.r;
function signed(q) { // 返回这个签名的唯一编号
  if (!isA(q.a) || !Number.isInteger(q.t) || Math.abs(now() - q.t) > 600 || !/^[0-9a-f]{16}$/.test(q.r)) say("时间过了，请重新点一次"); if (recoverAddress(text(q), String(q.sig || "")) !== q.a) say("签名和钱包对不上，请用这个钱包重新签"); return "s:" + q.a + ":" + q.t + ":" + q.r;
}

// ---------- 给客户看的 ----------
let memo = null; // { t, S }：同一台机器 3 秒内不重复读库，只给展示用
const peek = async (env) => { if (memo && Date.now() - memo.t < 3000) return memo.S; const S = await load(await open(env)); memo = { t: Date.now(), S }; return S; };
export function pub(S) {
  const { n, pool: P, cfg } = S, car = M.md(n.lp, P.ra, P.ls), left = M.full(S) ? 0 : Math.max(0, cfg.cap - car), days = []; for (let d = S.day; d > S.day - 15 && S.acc[d - 1]; d--) { const r = Number(BigInt(S.acc[d]) - BigInt(S.acc[d - 1])) / 1e18 * (1 - M.CUT.back / 1e4) / (P.ra / M.UA / (P.ls / M.UL)); days.push({ d, a: r * M.CUT.a / 1e4, b: r * M.CUT.b / 1e4 }); }
  const ice = (u) => (S.usr.get(u) || {}).hold, wq = (k) => M.sum(S.dep.filter((d) => d.s === k && d.src !== "?" && !ice(d.u)), (d) => d.q), qa = wq("a"), qb = wq("b"), off = (k) => M.mu(M.sum(S.pos.filter((p) => p.s === k && p.out && !ice(p.u)), (p) => p.lp), P["r" + k], P.ls), oa = off("a"), ob = off("b"), pair = Math.min(left, Math.max(0, qa - oa) + cfg.slack), U = [...S.usr.values()], least = (k, o, q, r) => (o > q && r < M.MIN[k] ? M.MIN[k] : r); // 等着下车的座位太小（不到最少能转的数）：也让人转得进来接
  return { ok: 1, on: cfg.open && cfg.cap > 0, v: cfg.v, min: M.MIN, lock: M.LOCK, cap: cfg.cap, car: { a: car, b: M.md(n.lp, P.rb, P.ls), lp: n.lp }, wait: { a: qa, b: qb }, room: { a: least("a", oa, qa, Math.max(0, oa + left - qa)), b: least("b", ob, qb, Math.max(0, ob + M.md(pair, P.rb, P.ra) - qb)) }, pool: P, now: now(), ...M.sched(S, now()), step: cfg.step, going: !!S.job, stop: S.halt.length > 0 || M.trouble(S).length > 0 || now() - S.yt > 7200 || (S.late > 0 && now() - S.late > 600), yt: S.yt, days, people: folks(S), seat: { n: M.CHIEFS, used: S.chiefs || 0 }, top: U.filter((r) => r.ga > 0).sort((a, b) => b.ga - a.ga || a.t - b.t).slice(0, 20).map((r) => ({ u: r.u, n: r.ga })) };
}
async function mine(db, S, a) {
  const r = S.usr.get(a), [led, lead] = await Promise.all([rows(db, "SELECT k,s,n,x,t FROM lp2_led WHERE u=? AND k<>'l' ORDER BY seq DESC LIMIT 60", a), rows(db, "SELECT st,nm FROM lp2_lead WHERE a=?", a)]), U = [...S.usr.values()];
  return { a, on: !!r || S.dep.some((d) => d.u === a), bal: r ? r.bal : 0, mode: r ? r.mode : 1, hold: r ? r.hold : 0, got: r ? r.got : 0, ga: r ? r.ga : 0, rank: r && r.ga ? 1 + U.filter((z) => z.ga > r.ga).length : 0, lead: r ? r.lead : "", dep: S.dep.filter((d) => d.u === a).map((d) => ({ ...d, go: M.aboard(S, d.id) ? 1 : 0 })), pos: S.pos.filter((p) => p.u === a && p.s !== "p"), pay: S.pay.filter((p) => p.u === a && p.why !== "own"), led, team: lead[0] || null };
}
// 团队业绩：官方线下面所有上了 V2 的人，不管中间隔着谁
async function crew(db, S, a) {
  const c = await chains(db, [...S.usr.keys()], 4000), on = new Set([...S.usr.keys()].filter((u) => c.above(u).includes(a))), z = { n: 0, a: 0, b: 0, qa: 0, qb: 0 }, W = {}, row = (u) => W[u] || (W[u] = { u, a: 0, b: 0, qa: 0, qb: 0, lp: 0 });
  S.pos.forEach((p) => { if (on.has(p.u) && p.s !== "p") { const n = M.md(p.lp, S.pool["r" + p.s], S.pool.ls), r = row(p.u); z[p.s] += n; r[p.s] += n; r.lp += p.lp; } }); S.dep.forEach((d) => { if (on.has(d.u) && d.src !== "?") { z["q" + d.s] += d.q; row(d.u)["q" + d.s] += d.q; } });
  const L = Object.values(W).sort((x, y) => y.lp - x.lp); z.n = L.length;
  return { ...z, slow: [...S.usr.keys()].some((u) => !c.done(u)) ? 1 : 0, list: L.slice(0, 200).map((r) => ({ u: r.u, a: r.a, b: r.b, qa: r.qa, qb: r.qb })) };
}

const fail = (e) => { if (e && e.say) return J({ error: e.message }, 400); console.error("lp2", e && e.stack); return J({ error: String((e && e.message) || e).slice(0, 200) }, 500); };
export async function onRequestGet(ctx) {
  try {
    const { env, request } = ctx, a = low(new URL(request.url).searchParams.get("a")); let S = await peek(env); if (!S) return J({ ok: 0, off: 1, now: now() }, 200, 5);
    if (now() - S.yt > 60) { // 隔了一个多小时没人来：先对完账再给他看；对不上的，页面写「先停一停」
      const old = now() - S.yt > 6000, job = checkAtomicRateLimits(env, env.TEAM_KV, ctx, [{ name: "lp2", key: "lp2:sync", limit: 1, ttlMs: 20000 }]).then(async (r) => { let Y = r.allowed && (await sync(env, ctx)); for (let i = 0; old && i < 3 && Y && Y.more; i++) Y = await sync(env, ctx); }).catch(() => {});
      if (old) { await job; memo = null; S = await peek(env); } else ctx.waitUntil(job);
    }
    return isA(a) ? J({ ...pub(S), me: await mine(await open(env), S, a) }) : J(pub(S), 200, 5);
  } catch (e) { return fail(e); }
}
export async function onRequestPost(ctx) {
  const { env, request } = ctx, kv = env.TEAM_KV;
  try {
    const b = await safeJsonBody(request, 20000); if (!b.ok) return J({ error: b.error }, 400); const q = b.body, act = String(q.act || ""); q.a = low(q.a);
    const ip = normRateIp(clientIp(request)), lim = await checkAtomicRateLimits(env, kv, ctx, [{ name: "ip", key: "lp2:ip:" + ip, limit: 60, ttlMs: 60000 }]); if (!lim.allowed) return J({ error: "点得太快了，歇一分钟" }, 429);
    const db = await open(env);
    if (act === "sync") { const r = await checkAtomicRateLimits(env, kv, ctx, [{ name: "lp2", key: "lp2:sync", limit: 1, ttlMs: 6000 }]); if (r.allowed) { await sync(env, ctx).catch((e) => { if (!e.halt) throw e; }); memo = null; } const S = await peek(env); return S ? J({ ...pub(S), me: isA(q.a) ? await mine(db, S, q.a) : null }) : J({ ok: 0, off: 1, now: now() }); }
    if (Object.keys(WORD).includes(act)) {                                                                                               // 客户：都要钱包签名
      const h = signed(q); memo = null;
      if (act === "team") { // 官方 P1 或以上 + 钱包持有创世域名，当场生效
        const S = await load(db), st = async () => ((await rows(db, "SELECT st FROM lp2_lead WHERE a=?", q.a))[0] || { st: 0 }).st; if (!S) say("还没开张"); if (q.a === S.cfg.v) say("专户不能申请专属社区"); const s0 = await st(); if (s0 === 2) say("平台已暂停该钱包的专属社区资格，如有疑问请联系客服。");
        const [lv, G] = await Promise.all([levelOf(q.a).catch(() => -1), genesis(ctx, q.a).catch(() => null)]);
        if (lv < 0) say("官方社区等级暂时没读到，请再点一次。");
        if (!G) say("域名没读到，请再点一次。");
        if (lv < 1 && !G.length) say("需要官方社区等级达到 P1 或以上，且钱包持有创世域名才能申请。");
        if (lv < 1) say("需要官方社区等级达到 P1 或以上才能申请（当前钱包未达 P1）。");
        if (!G.length) say("这个钱包里没有创世域名。刚买到的，等一两分钟再点；挂在市场里卖的不算。");
        if (s0 !== 1) {
          await sweep(ctx, db); const T = new Set((await rows(db, "SELECT nm FROM lp2_lead WHERE st=1")).map((r) => r.nm)), nm = G.find((x) => !T.has(x)); if (!nm) say("域名没读到，请再点一次。"); // 还记在别人名下：刚转过来，那一位的名单一时没读到。同一枚域名不能占两个席位
          await run(db, "INSERT INTO lp2_lead (a,st,t,nm) SELECT ?,1,?,? WHERE (SELECT COUNT(*) FROM lp2_lead WHERE st=1)<? ON CONFLICT(a) DO UPDATE SET st=1, t=excluded.t, nm=excluded.nm WHERE lp2_lead.st<>2", q.a, now(), nm, M.CHIEFS); // 数席位和占席位是一句话：两个人同时抢最后一个，只有一个能占到
          if ((await st()) !== 1) say("席位满了。有人把域名卖掉或转走，就会空出来。");
          const R = await leads(db, await load(db), 8000, true).catch(() => null); if (!R || R.slow) await step(db, "lead", h, (Z) => { M.rule(Z, "again", {}, now()); return JSON.stringify({ u: q.a, st: 1 }); }).catch(() => {}); // 他下面已经上车的人，马上归到他名下；一时没归完（节点慢）：记着全部重归，归完之前不发车。正在发车就算了，下次领收益之前本来就会全部重数
        }
        const Z = await load(db); return J({ ok: 1, me: await mine(db, Z, q.a), seat: pub(Z).seat });
      }
      if (act === "mine") { const S = await load(db), r = S && S.usr.get(q.a), L = await rows(db, "SELECT n,t FROM lp2_led WHERE u=? AND k='l' ORDER BY seq DESC LIMIT 60", q.a); return J({ ok: 1, led: r ? r.led : 0, list: L, crew: S ? await crew(db, S, q.a) : null }); }
      const S = await step(db, "ask", h, (Z) => { M.ask(Z, q.a, act, q.id, q.v, now()); return act + " " + q.a + " " + (q.id || "") + " " + (q.v === undefined ? "" : q.v); }); return J({ ok: 1, me: await mine(db, S, q.a) });
    }
    if (!(await adminKeyOk(env, readAdminKey(request, q, { allowQuery: false })))) return J({ error: "口令不对" }, 403); // 下面都是站长的
    memo = null; const out = (r) => new Response(JSON.stringify({ ok: 1, ...desk(r.S, r.C, r.st) }, num), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    if (act === "free") { // 重新给一次「退出质押」。no = 钱包明确回了「拒绝」，或者弹窗根本没出来，可以马上来；别的情况要等满 10 分钟：上一笔可能还在路上
      const S = await load(db), k = "exit:" + (S && S.job ? S.job.t : 0), z = await db.prepare("SELECT t FROM lp2_lk WHERE k=?").bind(k).first(); if (z && q.no !== 1 && now() - z.t < HOLD) say("上一笔可能还在路上，再等 " + Math.ceil((HOLD - now() + z.t) / 60) + " 分钟");
      await run(db, "DELETE FROM lp2_lk WHERE k=?", k); return out(await next(env, ctx, false));
    }
    if (act === "next") return out(await next(env, ctx, q.arm === 1));
    if (act === "go") { // 发车：算好这一班，冻结
      const z = await next(env, ctx, false); if (z.st.k !== "go") return out(z); const P = await agree([call(PAIR, "0x0902f1ac", hx(z.S.y - 600))]), r0 = Number(big(P[0], 1)) / Number(big(P[0], 0)) * Number(M.WA) / Number(M.WB), r1 = z.S.pool.rb / z.S.pool.ra; if (Math.abs(r1 / r0 - 1) > 0.02) say("池子的价格这十分钟跳了超过 2%，等它稳一点再发车");
      await step(db, "go", "", (Z) => { M.depart(seen(Z, z.S), { pool: Z.pool, room: room(Z), pend: z.C.pend, day: Z.day }, Z.yt); }); return out(await next(env, ctx, false));
    }
    if (act === "find") { const S = await load(db), a = low(q.u); if (!S || !isA(a)) say("地址不对"); const r = S.usr.get(a); return J({ ok: 1, me: await mine(db, S, a), row: r || null }); }
    if (act === "leadlist") {                                                                                                              // 有席位的排前面，再是平台取消的、域名不在了的
        const S = await load(db), L = [], C = {}; for (const [st, by] of [[1, "t DESC LIMIT 500"], [2, "t DESC LIMIT 200"], [3, "t DESC LIMIT 200"]]) L.push(...await rows(db, "SELECT * FROM lp2_lead WHERE st=? ORDER BY " + by, st));
        if (S) for (const r of S.usr.values()) if (r.lead) C[r.lead] = (C[r.lead] || 0) + 1; return J({ ok: 1, n: M.CHIEFS, list: L.map((l) => ({ ...l, led: S && S.usr.has(l.a) ? S.usr.get(l.a).led : 0, own: C[l.a] || 0 })) });
      }
    // 下面几样会改「钱发给谁」，光有口令不行，还要专户钱包签名
    const S0 = await load(db); if (!["cfg", "hold", "dst", "take", "seen", "lead"].includes(act)) say("不认识的操作"); const h = signed(q), d = q.d || {}; if (S0 ? q.a !== S0.cfg.v : act !== "cfg") say("要用专户钱包签名");
    if (act === "cfg") return J({ ok: 1, cfg: (await setup(env, db, S0, q.a, d, h)).cfg });
    if (act === "lead") { if (!isA(low(d.u)) || ![0, 2].includes(d.st)) say("参数不对"); /* 2 取消资格；0 让他能再申请 */ await step(db, "lead", h, (Z) => { M.rule(Z, "again", {}, now()); return JSON.stringify(d); }, () => [db.prepare("UPDATE lp2_lead SET st=?, t=? WHERE a=? AND (st=2 OR ?=2)").bind(d.st, now(), low(d.u), d.st), db.prepare("DELETE FROM lp2_lk WHERE k='who'")]); await leads(db, await load(db), 20000).catch(() => {}); return J({ ok: 1 }); } // 名单和「全部重归」一起写；这里没归完，打开后台时接着归
    const u = low(d.u), v = act === "dst" ? low(d.v) : d.v; if ((u && !isA(u)) || (act === "dst" && v && !isA(v))) say("地址不对"); const old = act === "take" && u ? (await veterans(env))[u] : 0; await step(db, act, h, (Z) => { M.rule(Z, act, { ...d, u, v, old }, now()); return JSON.stringify(d); }); return J({ ok: 1 });
  } catch (e) { return fail(e); }
}
// 开张 / 改设置。专户地址定了就不能换（账和链上累计都是跟着它的）
async function setup(env, db, S0, v, d, h) {
  const n = (x, a, b, z) => (x === undefined ? z : Number.isInteger(x) && x >= a && x <= b ? x : say("设置的数不对")), c0 = S0 ? S0.cfg : { v, own: "", open: 0, cap: 50e9, slack: 5e9, t0: 0, step: 3 * 86400, lead: 0, leadOn: 0, impl: "" };
  const c = { ...c0, own: d.own === undefined ? c0.own : low(d.own), open: n(d.open, 0, 1, c0.open), cap: n(d.cap, 0, 1e13, c0.cap), slack: n(d.slack, 0, 1e13, c0.slack), t0: n(d.t0, 1.7e9, 1e10, c0.t0), step: n(d.step, 3600, 30 * 86400, c0.step), lead: n(d.lead, 0, 1000, c0.lead), leadOn: n(d.leadOn, 0, 1, c0.leadOn), impl: d.impl === undefined ? c0.impl : low(d.impl) }; if (!isA(c.own) || c.own === c.v || (S0 && !/^[0-9a-f]{120}$/.test(c.impl)) || !c.t0) say("设置不全");
  if (S0) return step(db, "cfg", h, (Z) => { const z = { ...Z.cfg }; Object.keys(d).forEach((k) => { if (k in z && k !== "v") z[k] = c[k]; }); Z.cfg = z; if (d.own !== undefined) M.moved(Z); return JSON.stringify(d); }); // 只改这一次提到的那几项：两台设备同时改，谁也不盖掉谁。                               // 正在走的那一班早就算好冻结了，改设置不影响它；官方换了合约版本，也要能在半路上点「用新版本」
  const y = await tip(), at = hx(y), r = await agree([bal(AIL, v, at), bal(LGNS, v, at), bal(PAIR, v, at), call(GAUGE, "0x963fdeb3" + p32(PAIR) + p32(v), at), call(TURB, "0x9886c2a5" + p32(v), at), call(TURB, "0xc3f9ab58" + p32(v), at), slot(GAUGE, BASE + 2n, at), call(PAIR, "0x0902f1ac", at), call(PAIR, "0x18160ddd", at), ["eth_getBlockByNumber", [at, false]], ["eth_getCode", [v, at]], call(TURB, "0xed1bd76c" + p32(10n ** 18n), at), slot(GAUGE, BigInt(IMPL), at), slot(TURB, BigInt(IMPL), at), slot(ROUTER, BigInt(IMPL), at)]); c.impl = ver(r.slice(12));
  if (r[10] !== "0x") say("专户要用普通钱包"); if (big(r[3]) || big(r[4]) || big(r[5], 1)) say("这个钱包以前在官方质押或开过涡轮，账会混，请换一个全新的钱包"); const day = Number(big(r[6])), D = Array.from({ length: 16 }, (_, i) => day - 15 + i), A = await agree(D.map((x) => slot(GAUGE, accSlot(x), at)));
  const S = M.clean({ seq: 0, cfg: c, n: { qa: 0, qb: 0, ba: 0, oa: 0, ob: 0, lp: 0, dd: 0, car: 0 }, w: { ca: big(r[0]), cb: big(r[1]), cl: big(r[2]), cs: 0n, cc: 0n, cu: 0n, cr: 0n, ex: 0n }, ids: { dep: 0, pos: 0, pay: 0, rnd: 0 }, job: null, odd: [], y, yt: r[9].t, day, pool: { ra: M.down(big(r[7], 0), M.WA), rb: M.down(big(r[7], 1), M.WB), ls: M.down(big(r[8]), M.WL), px: Number(big(r[11]) / 10n ** 12n) / 1e6 }, acc: Object.fromEntries(D.map((x, i) => [x, String(big(A[i]))])) });
  await commit(db, S, "cfg", h, JSON.stringify(d)); return S;
}
