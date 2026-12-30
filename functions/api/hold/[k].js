// 试验节点：/api/hold/<链接口令>（站长 2026-12-29「先做实验页」）
// 要查的事：客户的钱包能不能「现在点确认、晚点再发出去」。站长把自己钱包里 Anubis 的节点临时换成这个网址，用 /autotest 页发一笔试验交易。
//   · 平常的请求原样转给官方节点，钱包照常用；
//   · 只有试验页发的那一种交易（转 0 个 DAI 给自己、末尾带记号）先存着不广播，等页面上点「放出去」才发；
//   · 平常的交易（转账、换币……）一律马上转发，绝不压。压着试验单时又发平常交易：序号更大就先把试验单放出去，序号一样就作废试验单，钱包不会卡住。
// 谁能用：只认一个链接口令，源码里只放它的哈希。STOP 之后不再压单，全部原样转发。
// 删掉这个文件之前，先确认站长的钱包已经换回原来的节点（看 hold_log 还有没有新请求），否则他钱包里的 Anubis 会连不上。
import { keccak256 } from "../../../lib/evmsig.js";
import * as secp from "../../../lib/vendor/secp256k1.js";

const KH = "483a0b8dd5ca839f46dc1d69dbeea536d616eea0263552a78a47ee2b30d70f4a";
const UP = ["https://rpc.anubispace.org", "https://rpc4.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org", "https://rpc.ailgns.dev"];
const MARK = "61696c676e732d74657374"; // "ailgns-test"
const STOP = Date.UTC(2027, 0, 6);
const PROBE_TO = "0x000000000000000000000000000000000000a119", PROBE_DATA = "0x61696c67", PROBE_RES = "0x61696c676e732d686f6c64"; // "ailgns-hold"：页面靠它认出钱包连的是不是这个节点
const HEAD = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "cache-control": "no-store" };
const J = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { "content-type": "application/json; charset=utf-8", ...HEAD } });
const low = (x) => String(x || "").toLowerCase();
const isAddr = (x) => /^0x[0-9a-f]{40}$/.test(x), isHash = (x) => /^0x[0-9a-f]{64}$/.test(x);

// ---------- 拆开一笔签好的交易 ----------
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const toB = (h) => Uint8Array.from((h.length % 2 ? "0" + h : h).match(/../g) || [], (x) => parseInt(x, 16));
function cat(a) { let n = 0; for (const x of a) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of a) { o.set(x, n); n += x.length; } return o; }
function rd(b, i) { // RLP 读一项 → [值, 下一个位置]；列表给数组，其余给字节
  const c = b[i], len = (k) => { let n = 0; for (let j = 0; j < k; j++) n = n * 256 + b[i + 1 + j]; return n; };
  if (c === undefined) throw new Error("rlp");
  if (c < 0x80) return [b.slice(i, i + 1), i + 1];
  const list = c >= 0xc0, off = list ? 0xc0 : 0x80, k = c - off > 55 ? c - off - 55 : 0, n = k ? len(k) : c - off, s = i + 1 + k, e = s + n;
  if (e > b.length) throw new Error("rlp");
  if (!list) return [b.slice(s, e), e];
  const out = []; let p = s;
  while (p < e) { const r = rd(b, p); out.push(r[0]); p = r[1]; }
  if (p !== e) throw new Error("rlp");
  return [out, e];
}
function wr(x) { // RLP 写回去（算签名用的哈希）
  const list = Array.isArray(x), body = list ? cat(x.map(wr)) : x, off = list ? 0xc0 : 0x80;
  if (!list && x.length === 1 && x[0] < 0x80) return x;
  if (body.length < 56) return cat([Uint8Array.of(off + body.length), body]);
  const l = toB(body.length.toString(16)); return cat([Uint8Array.of(off + 55 + l.length), l, body]);
}
const num = (b) => b.length ? BigInt("0x" + toHex(b)) : 0n, q = (b) => "0x" + num(b).toString(16);
/// 认得的交易类型（老式 / 1 / 2）→ { h 哈希, a 发送人, n 序号, ours 是不是试验单, o 给钱包看的样子 }；认不得返回 null，照常转发
export function parse(raw) {
  try {
    const b = toB(raw.slice(2)); let f, o, un, rec;
    if (b[0] >= 0xc0) {
      f = rd(b, 0); if (f[1] !== b.length || f[0].length !== 9) return null; f = f[0];
      const v = num(f[6]), cid = v >= 35n ? (v - 35n) >> 1n : 0n;
      rec = Number(v >= 35n ? (v - 35n) & 1n : v - 27n);
      un = wr(f.slice(0, 6).concat(cid ? [toB(cid.toString(16)), new Uint8Array(0), new Uint8Array(0)] : []));
      o = { type: "0x0", nonce: q(f[0]), gasPrice: q(f[1]), gas: q(f[2]), to: f[3], value: f[4], input: f[5], chainId: "0x" + cid.toString(16), v: q(f[6]), r: f[7], s: f[8] };
    } else {
      f = rd(b, 1); if (f[1] !== b.length) return null; f = f[0];
      if (b[0] === 2 && f.length === 12) o = { type: "0x2", chainId: q(f[0]), nonce: q(f[1]), maxPriorityFeePerGas: q(f[2]), maxFeePerGas: q(f[3]), gasPrice: q(f[3]), gas: q(f[4]), to: f[5], value: f[6], input: f[7], accessList: [], v: q(f[9]), yParity: q(f[9]), r: f[10], s: f[11] };
      else if (b[0] === 1 && f.length === 11) o = { type: "0x1", chainId: q(f[0]), nonce: q(f[1]), gasPrice: q(f[2]), gas: q(f[3]), to: f[4], value: f[5], input: f[6], accessList: [], v: q(f[8]), yParity: q(f[8]), r: f[9], s: f[10] };
      else return null;
      rec = Number(num(f[f.length - 3])); un = cat([b.slice(0, 1), wr(f.slice(0, -3))]);
    }
    if (rec !== 0 && rec !== 1) return null;
    const pub = secp.Signature.fromCompact(toHex(o.r).padStart(64, "0") + toHex(o.s).padStart(64, "0")).addRecoveryBit(rec).recoverPublicKey(keccak256(un)).toRawBytes(false);
    const a = "0x" + toHex(keccak256(pub.slice(1)).slice(12)), to = o.to.length === 20 ? "0x" + toHex(o.to) : null, h = "0x" + toHex(keccak256(b));
    const ours = to === a && num(o.value) === 0n && toHex(o.input).startsWith(MARK) && o.chainId === "0x1a3a";
    return { h, a, n: Number(BigInt(o.nonce)), ours, o: { ...o, hash: h, from: a, to, value: q(o.value), input: "0x" + toHex(o.input), r: q(o.r), s: q(o.s), blockHash: null, blockNumber: null, transactionIndex: null } };
  } catch (e) { return null; }
}

// ---------- 官方节点 ----------
async function ask(u, body, ms) { const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(ms || 6000) }); return JSON.parse(await r.text()); }
async function pass(call) { // 平常请求：一个不通换下一个
  const body = JSON.stringify(call);
  for (const u of UP) { try { const j = await ask(u, body); if (Array.isArray(j) || (j && (j.result !== undefined || j.error))) return j; } catch (e) {} }
  return null;
}
async function push(raw) { // 广播：五个节点一起发，有一个收下就算
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: [raw] });
  const rs = await Promise.all(UP.map((u) => ask(u, body, 8000).catch(() => null)));
  const y = rs.find((r) => r && r.result), e = rs.find((r) => r && r.error);
  if (y) return { h: y.result };
  if (rs.some((r) => r && r.error && /already known|known transaction/i.test(r.error.message || ""))) return { h: "" };
  return { e: e ? e.error : { code: -32000, message: "no node answered" } };
}
// 官方节点上有没有这笔：2 上链成功 / 3 上链失败 / 1 在排队 / 0 三个节点都说没有 / -1 没问到（不能当成没有）
async function onChain(h) {
  const body = JSON.stringify([["eth_getTransactionReceipt", 1], ["eth_getTransactionByHash", 2]].map(([method, id]) => ({ jsonrpc: "2.0", id, method, params: [h] })));
  const rs = (await Promise.all(UP.slice(0, 3).map((u) => ask(u, body).catch(() => null)))).filter(Array.isArray);
  const pick = (id) => rs.map((r) => (r.find((x) => x.id === id) || {}).result).find(Boolean), c = pick(1);
  if (c) return c.status === "0x1" ? 2 : 3;
  if (pick(2)) return 1;
  return rs.length === 3 && rs.every((r) => r.length === 2 && r.every((x) => x.result === null)) ? 0 : -1;
}

// ---------- 存单 ----------
const ready = new WeakSet();
async function init(db) {
  if (ready.has(db)) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS hold_tx (h TEXT PRIMARY KEY, a TEXT NOT NULL, n INTEGER NOT NULL, raw TEXT NOT NULL, st TEXT NOT NULL, src TEXT NOT NULL, t INTEGER NOT NULL, t2 INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS hold_log (k TEXT PRIMARY KEY, n INTEGER NOT NULL, t1 INTEGER NOT NULL, t2 INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS hold_ev (id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER NOT NULL, a TEXT NOT NULL, e TEXT NOT NULL, v TEXT NOT NULL)"),
  ]);
  ready.add(db);
}
const safe = (p, d) => Promise.resolve(p).catch(() => d); // 数据库出问题：平常的请求和交易照样转发，不能连累钱包
const kept = async (db, a) => (await db.prepare("SELECT * FROM hold_tx WHERE a=? AND st='held' ORDER BY n").bind(a).all()).results || [];
const mark = (db, h, st) => db.prepare("UPDATE hold_tx SET st=?, t2=? WHERE h=? AND st='held'").bind(st, Date.now(), h).run();
const ev = (db, a, e, v) => db.prepare("INSERT INTO hold_ev (t,a,e,v) VALUES (?,?,?,?)").bind(Date.now(), String(a || "").slice(0, 42), String(e || "").slice(0, 40), String(v == null ? "" : v).slice(0, 600)).run();
async function keep(db, x, raw, src) {
  await db.batch([
    db.prepare("UPDATE hold_tx SET st='drop', t2=? WHERE a=? AND n=? AND st='held' AND h<>?").bind(Date.now(), x.a, x.n, x.h), // 同一个序号又来一笔：旧的作废
    db.prepare("INSERT INTO hold_tx (h,a,n,raw,st,src,t) VALUES (?,?,?,?,'held',?,?) ON CONFLICT(h) DO UPDATE SET st='held', t2=0 WHERE hold_tx.st='drop'").bind(x.h, x.a, x.n, raw, src, Date.now()), // 作废过的又发来：重新压住；已经放出去的不动
  ]);
}
async function letGo(db, y) { const r = await push(y.raw); if (r.e) await ev(db, y.a, "放出去没成", y.h + " " + (r.e.message || "")); else await mark(db, y.h, "sent"); return r; }

// 钱包发来一笔签好的交易
async function send(db, raw) {
  const x = parse(raw);
  if (x && x.ours && Date.now() < STOP) {
    if (!db) return { e: { code: -32000, message: "test node storage is down, please try again" } };
    try { await keep(db, x, raw, "rpc"); } catch (e) { return { e: { code: -32000, message: "test node storage is down, please try again" } }; }
    await safe(ev(db, x.a, "节点收到", "序号 " + x.n + " " + x.h)); return { h: x.h };
  }
  if (x && db) for (const y of await safe(kept(db, x.a), [])) { if (y.n === x.n) await safe(mark(db, y.h, "drop")); else if (y.n < x.n) await safe(letGo(db, y)); }
  const r = await push(raw);
  return r.e ? r : { h: r.h || (x && x.h) };
}

// 一批里有没有要我们自己处理的；没有就整批原样转给官方节点
const special = (c) => { const m = c && c.method, p = (c && c.params) || []; return m === "eth_sendRawTransaction" || m === "eth_getTransactionByHash" || (m === "eth_getTransactionCount" && p[1] === "pending") || (m === "eth_call" && !!p[0] && low(p[0].to) === PROBE_TO); };
async function one(db, c) {
  const id = c && c.id !== undefined ? c.id : null, m = String((c && c.method) || ""), p = (c && Array.isArray(c.params) && c.params) || [];
  const ok = (result) => ({ jsonrpc: "2.0", id, result }), no = (error) => ({ jsonrpc: "2.0", id, error });
  if (!/^(eth|net|web3)_[A-Za-z0-9]{1,60}$/.test(m)) return no({ code: -32601, message: "method not available" });
  if (m === "eth_chainId") return ok("0x1a3a");
  if (m === "net_version") return ok("6714");
  if (m === "eth_call" && p[0] && low(p[0].to) === PROBE_TO && low(p[0].data || p[0].input) === PROBE_DATA) return ok(PROBE_RES);
  if (m === "eth_sendRawTransaction") {
    if (!/^0x[0-9a-fA-F]{2,200000}$/.test(p[0] || "")) return no({ code: -32602, message: "invalid raw transaction" });
    const r = await send(db, p[0]); return r.e ? no(r.e) : ok(r.h);
  }
  if (m === "eth_getTransactionByHash" && db && isHash(low(p[0]))) { // 压着的那笔：如实说「有这笔、还没上链」
    const y = await safe(db.prepare("SELECT raw FROM hold_tx WHERE h=? AND st='held'").bind(low(p[0])).first(), null), x = y && parse(y.raw);
    if (x) return ok(x.o);
  }
  const r = await pass({ jsonrpc: "2.0", id, method: m, params: p });
  if (!r) return no({ code: -32000, message: "upstream not available" });
  if (m === "eth_getTransactionCount" && db && p[1] === "pending" && r.result && isAddr(low(p[0]))) { // 压着的也算进「排队中的序号」
    let n = parseInt(r.result, 16); for (const y of await safe(kept(db, low(p[0])), [])) if (y.n === n) n++;
    return ok("0x" + n.toString(16));
  }
  return r;
}

// ---------- 试验页自己的动作 ----------
async function act(db, b, tag) {
  const a = low(b.addr);
  if (b.act === "ev") { await ev(db, a, b.e, (b.v == null ? "" : String(b.v)).slice(0, 560) + (b.net ? " [网 " + tag + "]" : "")); return { ok: true }; }
  if (!isAddr(a)) return { ok: false, error: "地址不对" };
  if (b.act === "sig") { // 钱包「只签名」给回来的交易
    const x = /^0x[0-9a-fA-F]{2,20000}$/.test(b.raw || "") ? parse(b.raw) : null;
    if (!x || !x.ours || x.a !== a) { await ev(db, a, "签名内容不对", String(b.raw || "").slice(0, 200)); return { ok: false, error: "签名内容不对" }; }
    if (Date.now() >= STOP) return { ok: false, error: "试验已经结束" };
    await keep(db, x, b.raw, "sig"); await ev(db, a, "只签名收到", "序号 " + x.n + " " + x.h); return { ok: true, h: x.h };
  }
  if (b.act === "go") { const out = []; for (const y of await kept(db, a)) { const r = await letGo(db, y); out.push({ h: y.h, n: y.n, ok: !r.e, error: r.e ? String(r.e.message || "").slice(0, 160) : "" }); } return { ok: true, list: out }; }
  if (b.act === "drop") { for (const y of await kept(db, a)) await mark(db, y.h, "drop"); return { ok: true }; }
  return { ok: false, error: "不认识的动作" };
}
async function view(db, u) {
  if (u.searchParams.get("all") === "1") {
    const [tx, log, evs] = await Promise.all(["SELECT h,a,n,st,src,t,t2 FROM hold_tx ORDER BY t DESC LIMIT 50", "SELECT * FROM hold_log ORDER BY t2 DESC LIMIT 200", "SELECT * FROM hold_ev ORDER BY id DESC LIMIT 200"].map(async (s) => (await db.prepare(s).all()).results || []));
    return { tx, log, ev: evs };
  }
  const a = low(u.searchParams.get("addr")), h = low(u.searchParams.get("h"));
  if (!isAddr(a)) return { list: [] };
  const list = (await db.prepare("SELECT h,n,st,src,t,t2 FROM hold_tx WHERE a=? ORDER BY t DESC LIMIT 6").bind(a).all()).results || [];
  await Promise.all(list.map(async (x) => { x.chain = await onChain(x.h); }));
  return { list, other: isHash(h) && !list.some((x) => x.h === h) ? { h, chain: await onChain(h) } : null };
}

export async function onRequest(ctx) {
  const rq = ctx.request, k = String((ctx.params && ctx.params.k) || "");
  if (rq.method === "OPTIONS") return new Response(null, { status: 204, headers: HEAD });
  const sha = async (s) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
  if (await sha(k) !== KH) return J({ error: "not found" }, 404);
  let db = ctx.env.CNH_DB || null;
  try { if (db) await init(db); } catch (e) { db = null; }   // 存单库出问题：平常请求照样转发，钱包不受影响
  if (rq.method === "GET") return db ? J(await view(db, new URL(rq.url))) : J({ error: "no db" }, 503);
  if (rq.method !== "POST") return J({ error: "method" }, 405);
  const t = await rq.text(); let b;
  if (t.length > 262144) return J({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "too large" } }, 413);
  try { b = JSON.parse(t); } catch (e) { return J({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, 400); }
  // 网络记号：同一个网络来的请求记号相同，用来看「钱包的请求是手机自己发的，还是它的服务器代发的」。只存哈希的前 6 位，不存 IP
  const tag = (await sha(k + (rq.headers.get("cf-connecting-ip") || ""))).slice(0, 6);
  if (b && !Array.isArray(b) && b.act) return db ? J(await act(db, b, tag)) : J({ ok: false, error: "no db" }, 503);
  const list = Array.isArray(b) ? b : [b];
  if (!list.length || list.length > 100) return J({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "bad batch" } }, 400);
  if (db) { // 只记「哪种请求来过几次」，好看出钱包隔多久来问一次
    const ua = (rq.headers.get("user-agent") || "").slice(0, 90), now = Date.now(), c = {};
    for (const x of list) { const m = String((x && x.method) || "?").slice(0, 60); c[m] = (c[m] || 0) + 1; }
    const w = db.batch(Object.keys(c).slice(0, 12).map((m) => db.prepare("INSERT INTO hold_log (k,n,t1,t2) VALUES (?,?,?,?) ON CONFLICT(k) DO UPDATE SET n=n+excluded.n, t2=excluded.t2").bind(m + "|" + tag + "|" + ua, c[m], now, now))).catch(() => {});
    if (ctx.waitUntil) ctx.waitUntil(w); else await w;
  }
  if (Array.isArray(b) && !b.some(special)) { const r = await pass(b); return r ? J(r) : J({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "upstream not available" } }, 502); }
  const out = []; for (let i = 0; i < list.length; i += 8) out.push(...await Promise.all(list.slice(i, i + 8).map((c) => one(db, c).catch(() => ({ jsonrpc: "2.0", id: c && c.id !== undefined ? c.id : null, error: { code: -32000, message: "test node error" } })))));
  return J(Array.isArray(b) ? out : out[0]);
}
