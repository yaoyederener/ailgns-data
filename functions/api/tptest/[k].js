// TP 高价试签页的后台：/api/tptest/<口令>（站长 2027-01-03 点头的「手机关」，隐藏，只给他试，1 月 18 日自己停）。
// 只做三件事：① 看这个钱包在四个官方节点上的序号、余额、等待区里有没有它的交易
//   ② 把第 1 下签的那张 20 gwei 的 0 元单发出去、占掉那个序号，第 2 下签的高价单就永远作废　③ 记下试出来的几个数
// 高价单的签名从不离开手机：除了 ② 那一张，凡是带着一长串签名的，一律不收、不记
import { parse, toHex } from "../../../lib/signedtx.js";
import { NODE_RPC, RPCS } from "../../../lib/teamlib.js";
import { checkAtomicRateLimits } from "../../../lib/sec.js";
import { clientIp } from "../../../lib/clientip.js";

const KH = "ed1a4aa45f5e33a0ce89fc03addc80aa8d7f7de428995fc5ff2a206bb17ef0de", STOP = Date.UTC(2027, 0, 18);
const OFF = RPCS.filter((u) => u !== NODE_RPC), TAG = "747074657374", CHEAP = 30n * 10n ** 9n; // TAG = "tptest"
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const low = (x) => String(x || "").toLowerCase(), isAddr = (x) => /^0x[0-9a-f]{40}$/.test(x), isHash = (x) => /^0x[0-9a-f]{64}$/.test(x);
const hex = (x) => (typeof x === "string" && /^0x[0-9a-f]+$/i.test(x) ? BigInt(x) : null), gwei = (x) => Number((hex(x) || 0n) / 10n ** 6n) / 1000;

async function ask(u, Q) {
  try {
    const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Q.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }))), signal: AbortSignal.timeout(6000) });
    const j = JSON.parse(await r.text()), o = new Array(Q.length).fill(null);
    if (!Array.isArray(j)) return null;
    for (const x of j) if (x && x.id >= 0 && x.id < Q.length) o[x.id] = x;
    return o;
  } catch (e) { return null; }
}

// 序号取最大的（慢一拍的节点不算数）；等待区各节点各看各的，合起来
async function look(a) {
  const L = (await Promise.all(OFF.map((u) => ask(u, [["eth_getTransactionCount", [a, "latest"]], ["eth_getTransactionCount", [a, "pending"]], ["eth_getBalance", [a, "latest"]], ["txpool_contentFrom", [a]]])))).filter((x) => x && hex((x[0] || {}).result) !== null);
  if (!L.length) return { ok: 0, e: "busy" };
  const top = (i) => Math.max(...L.map((x) => Number(hex((x[i] || {}).result) || 0n))), seen = {};
  for (const x of L) for (const p of Object.values((x[3] || {}).result || {})) for (const t of Object.values(p || {})) if (t && t.hash) seen[t.hash] = [Number(hex(t.nonce) || 0n), gwei(t.gasPrice)];
  const b = L.map((x) => hex((x[2] || {}).result)).find((x) => x !== null);
  return { ok: 1, n: top(0), p: top(1), dai: b === undefined ? 0 : Number(b / 10n ** 14n) / 10000, q: Object.values(seen), s: L.length };
}

async function mined(h) { // 一笔交易上链没有、实际按什么价扣的
  for (const u of OFF) {
    const x = await ask(u, [["eth_getTransactionReceipt", [h]], ["eth_getTransactionByHash", [h]]]), r = x && x[0] && x[0].result, t = x && x[1] && x[1].result;
    if (r) { const p = hex(r.effectiveGasPrice) || hex((t || {}).gasPrice) || 0n; return { ok: 1, done: 1, good: r.status === "0x1" ? 1 : 0, gwei: Number(p / 10n ** 6n) / 1000, paid: Number(p * (hex(r.gasUsed) || 0n) / 10n ** 10n) / 1e8 }; }
    if (t) return { ok: 1, done: 0, gwei: gwei(t.gasPrice) };
  }
  return { ok: 1, done: 0 };
}

async function spend(a, raw) { // ② 只认第 1 下那张：自己转给自己、0 元、带记号、不超过 30 gwei
  const x = /^0x[0-9a-f]{160,1200}$/i.test(raw) ? parse(low(raw)) : null;
  if (!x || x.chain !== 6714 || x.a !== a || x.to !== a || x.value !== 0n || !x.data.startsWith(TAG) || x.price > CHEAP || x.gas > 40000n) return { ok: 0, e: "not the cheap one" };
  const L = await Promise.all(OFF.map((u) => ask(u, [["eth_sendRawTransaction", [low(raw)]]]))), m = L.map((r) => (r && r[0]) || {});
  if (m.some((r) => r.result || /already known|nonce too low/i.test((r.error || {}).message || ""))) return { ok: 1, h: x.h };
  return { ok: 0, e: String((m.map((r) => (r.error || {}).message).find(Boolean)) || "busy").slice(0, 120) };
}

export async function onRequestPost(ctx) {
  const env = ctx.env, k = String((ctx.params && ctx.params.k) || "");
  const h = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(k))));
  if (h !== KH || Date.now() > STOP) return J({ ok: 0, e: "not found" }, 404);
  const t = await ctx.request.text(); let b = null;
  try { b = t.length < 4000 ? JSON.parse(t) : null; } catch (e) { b = null; }
  const a = low(b && b.a);
  if (!b || !isAddr(a)) return J({ ok: 0, e: "bad" }, 400);
  const lim = await checkAtomicRateLimits(env, env.TEAM_KV, ctx, [{ name: "tpt", key: "tpt:" + clientIp(ctx.request), ttlMs: 600000, limit: 240 }]);
  if (!lim.allowed) return J({ ok: 0, e: "slow down" }, 429);
  if (b.act === "look") return J(await look(a));
  if (b.act === "tx") return isHash(low(b.h)) ? J(await mined(low(b.h))) : J({ ok: 0, e: "bad" }, 400);
  if (b.act === "spend") return J(await spend(a, String(b.raw || "")));
  if (b.act === "log") {
    const s = String(b.s || "").slice(0, 24), j = String(b.j || "").slice(0, 700);
    if (/[0-9a-f]{90,}/i.test(s + j)) return J({ ok: 0, e: "no signatures here" }, 400);
    try {
      await env.CNH_DB.prepare("CREATE TABLE IF NOT EXISTS tpt_log (id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER NOT NULL, a TEXT NOT NULL, s TEXT NOT NULL, j TEXT NOT NULL)").run();
      await env.CNH_DB.prepare("INSERT INTO tpt_log (t,a,s,j) VALUES (?,?,?,?)").bind(Date.now(), a, s, j).run();
    } catch (e) { return J({ ok: 0, e: "db" }, 503); }
    return J({ ok: 1 });
  }
  return J({ ok: 0, e: "bad" }, 400);
}
