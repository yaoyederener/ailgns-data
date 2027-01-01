// 钱包连的 Anubis 节点：https://ailgns.dev/api/rpc（债券「自动领」、LGNS 销毁「自动抢」用，站长 2026-12-30）
//   · 平常的请求原样转给官方节点，钱包照常用；平常的交易马上转发，绝不压
//   · 只有本站发的那两种（替自己领债券、销毁自己的 500 LGNS，末尾带记号）先压着，到点再发；约销毁以前签的取消单（给自己转 0 个 DAI，末尾也带记号）只存着。规矩都在 lib/bondauto.js
// 不记客户的 IP，也不记查过什么。删掉或改名以前，先确认没有客户的钱包还连着它，否则他们钱包里的 Anubis 会连不上。
import { NODE_RPC, RPCS } from "../../lib/teamlib.js";
import { ask, forward, heldRaw, hold, isHash, low, marked, open, parse, spare, sparing } from "../../lib/bondauto.js";

const PROBE_TO = "0x000000000000000000000000000000000000a119", PROBE_DATA = "0x61696c67", PROBE_RES = "0x61696c676e732d6175746f"; // 页面问这一句，答 "ailgns-auto" 就知道钱包连的是这里
const PAGE = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>AiLGNS 节点网址</title>
<body style="margin:0;padding:32px 20px;font:17px/1.7 -apple-system,system-ui,sans-serif;color:#2e2654;background:#faf8ff"><h1 style="font-size:21px">这是给钱包用的节点网址，不是网页</h1>
<p>把它复制到欧易钱包里 Anubis 的「RPC URL」那一格，就能用「债券自动领」和「LGNS 销毁自动抢」。</p><p><a style="color:#5b2fb0;font-weight:700" href="https://ailgns.dev/#/power?tab=bond">看一步一图的教程</a></p>
<p style="color:#6b6480;font-size:14px">AiLGNS Anubis RPC, chain ID 6714. Paste this address into your wallet as the RPC URL.</p></body></html>`; // 有人会把节点网址当网页打开
const HEAD = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "cache-control": "no-store" };
const J = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { "content-type": "application/json; charset=utf-8", ...HEAD } });
const bad = (code, message, status) => J({ jsonrpc: "2.0", id: null, error: { code, message } }, status);

const OFF = RPCS.filter((u) => u !== NODE_RPC);
let good = 0, own = 0; // good：上次答得最快的官方节点，下次先问它；own：官方都没答上来的，这个时间以前先问自己的
// 平常请求：先问一个，1.2 秒没回话或者出错就再问下一个，谁先答用谁的；五个都不行返回 null
// 我们自己的节点排最后，只当备用：它手里可能有官方没收的交易，由它答「下一笔该是第几号」，钱包会跳过一号，后面的全卡住
function pass(call) {
  const t = JSON.stringify(call), N = RPCS.length, L = OFF.map((_, i) => OFF[(good + i) % OFF.length]); L.splice(Date.now() < own ? 0 : N, 0, NODE_RPC);
  return new Promise((yes) => {
    let done = false, left = N, i = 0, timer;
    const end = (j, u) => { if (done) return; done = true; clearTimeout(timer); if (j && u !== NODE_RPC) good = OFF.indexOf(u); else if (j && Date.now() > own) own = Date.now() + 30e3; yes(j); };
    (function next() {
      clearTimeout(timer);
      if (done || i === N) return;
      const u = L[i++];
      timer = setTimeout(next, 1200);
      ask(u, t, 8000).then((j) => { if (!(Array.isArray(j) || (j && (j.result !== undefined || j.error)))) throw new Error("bad"); end(j, u); }).catch(() => { if (!--left) end(null); else next(); });
    })();
  });
}

// 一批里有没有要自己处理的；没有就整批原样转
const special = (c) => { const m = c && c.method, p = (c && c.params) || []; return /^eth_send/.test(m) || m === "eth_getTransactionByHash" || (m === "eth_call" && !!p[0] && low(p[0].to) === PROBE_TO); };
async function one(ctx, dbP, c) {
  const id = c && c.id !== undefined ? c.id : null, m = String((c && c.method) || ""), p = (c && Array.isArray(c.params) && c.params) || [];
  const ok = (result) => ({ jsonrpc: "2.0", id, result }), no = (error) => ({ jsonrpc: "2.0", id, error });
  if (!/^(eth|net|web3)_[A-Za-z0-9]{1,60}$/.test(m)) return no({ code: -32601, message: "method not available" });
  if (/^eth_send/.test(m) && m !== "eth_sendRawTransaction") return no({ code: -32601, message: "method not available" }); // 发交易只走下面那一条路，带记号的不会从旁边漏出去
  if (m === "eth_chainId") return ok("0x1a3a");
  if (m === "net_version") return ok("6714");
  if (m === "eth_call" && p[0] && low(p[0].to) === PROBE_TO && low(p[0].data || p[0].input) === PROBE_DATA) return ok(PROBE_RES);
  if (m === "eth_sendRawTransaction") {
    if (!/^0x([0-9a-fA-F]{2}){1,100000}$/.test(p[0] || "")) return no({ code: -32602, message: "invalid raw transaction" });
    const x = parse(p[0]), db = await dbP(), r = await (marked(x, p[0]) ? hold : sparing(x) ? spare : forward)(ctx, db, p[0], x);
    return r.e ? no(r.e) : ok(r.h);
  }
  const r = await pass({ jsonrpc: "2.0", id, method: m, params: p });
  if (m === "eth_getTransactionByHash" && !(r && r.result) && isHash(low(p[0]))) { // 压着的那笔：如实说「有这笔、还没上链」
    const db = await dbP(), x = db && parse(await heldRaw(db, low(p[0])).catch(() => ""));
    if (x) return ok(x.o);
  }
  return r || no({ code: -32000, message: "upstream not available" });
}

export async function onRequest(ctx) {
  const rq = ctx.request;
  if (rq.method === "OPTIONS") return new Response(null, { status: 204, headers: HEAD });
  if (rq.method !== "POST") return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", ...HEAD } });
  const t = await rq.text(); let b, dbQ;
  if (t.length > 262144) return bad(-32600, "too large", 413);
  try { b = JSON.parse(t); } catch (e) { return bad(-32700, "parse error", 400); }
  const list = Array.isArray(b) ? b : [b], db = () => dbQ || (dbQ = open(ctx.env));
  if (!list.length || list.length > 100) return bad(-32600, "bad batch", 400);
  if (Array.isArray(b) && !b.some(special)) { const r = await pass(b); return r ? J(r) : bad(-32000, "upstream not available", 502); }
  const out = []; for (let i = 0; i < list.length; i += 5) out.push(...await Promise.all(list.slice(i, i + 5).map((c) => one(ctx, db, c).catch(() => ({ jsonrpc: "2.0", id: c && c.id !== undefined ? c.id : null, error: { code: -32000, message: "node error" } })))));
  return J(Array.isArray(b) ? out : out[0]);
}
